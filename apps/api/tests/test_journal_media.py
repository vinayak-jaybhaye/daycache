"""Integration tests for the journal entry media attachment endpoints and stale media prevention.

Exposed through entries endpoints:
  POST   /api/v1/entries/{id}/media/upload
  POST   /api/v1/entries/{id}/media/{media_id}/confirm
  DELETE /api/v1/entries/{id}/media/{media_id}
"""

from __future__ import annotations

import uuid
from collections.abc import AsyncGenerator
from typing import Any

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_arq_pool
from app.db.enums import MediaUploadStatus
from app.db.models import Media
from app.main import app
from app.storage.base import StorageBackend
from app.storage.factory import get_storage


class InMemoryStorage(StorageBackend):
    """Thread-safe, dict-backed storage backend for tests."""

    def __init__(self) -> None:
        self._data: dict[str, bytes] = {}

    async def upload(self, key: str, data: bytes, content_type: str) -> str:
        self._data[key] = data
        return key

    async def download(self, key: str) -> bytes:
        if key not in self._data:
            raise FileNotFoundError(f"Object not found: {key!r}")
        return self._data[key]

    async def delete(self, key: str) -> None:
        if key not in self._data:
            raise FileNotFoundError(f"Object not found: {key!r}")
        del self._data[key]

    async def get_url(self, key: str, *, expires_in: int = 3600) -> str:
        return f"http://fake-storage/{key}"

    async def generate_presigned_put(
        self, key: str, mime_type: str, *, expires_in: int = 300
    ) -> str:
        return f"http://fake-storage/put/{key}"

    async def object_exists(self, key: str) -> bool:
        return key in self._data


class FakeArqPool:
    """Captures enqueued ARQ jobs without touching Redis."""

    def __init__(self) -> None:
        self.enqueued: list[tuple[str, tuple[Any, ...], dict[str, Any]]] = []

    async def enqueue_job(self, function_name: str, *args: Any, **kwargs: Any) -> None:
        self.enqueued.append((function_name, args, kwargs))


@pytest_asyncio.fixture
async def storage() -> InMemoryStorage:
    return InMemoryStorage()


@pytest_asyncio.fixture
async def arq_pool() -> FakeArqPool:
    return FakeArqPool()


@pytest_asyncio.fixture
async def auth_headers(
    async_client: AsyncClient,
) -> dict[str, str]:
    """Register a user and return session cookie headers."""
    reg = await async_client.post(
        "/api/v1/auth/register",
        json={
            "email": f"journal-media-test-{uuid.uuid4().hex[:8]}@example.com",
            "password": "Test1234!secure",
            "display_name": "Journal Media Tester",
        },
    )
    assert reg.status_code == 201, reg.json()

    login = await async_client.post(
        "/api/v1/auth/login",
        json={
            "email": reg.json()["email"],
            "password": "Test1234!secure",
            "installation_id": str(uuid.uuid4()),
            "device_name": "Test Device",
            "platform": "web",
        },
    )
    assert login.status_code == 200, login.json()
    cookie_header = login.headers.get("set-cookie", "")
    return {"Cookie": cookie_header.split(";")[0]}


@pytest_asyncio.fixture(autouse=True)
async def override_deps(
    storage: InMemoryStorage,
    arq_pool: FakeArqPool,
    db_session: AsyncSession,
) -> AsyncGenerator[None, None]:
    async def _get_storage() -> StorageBackend:
        return storage

    async def _get_arq_pool() -> FakeArqPool:
        return arq_pool

    app.dependency_overrides[get_storage] = _get_storage
    app.dependency_overrides[get_arq_pool] = _get_arq_pool
    yield
    app.dependency_overrides.pop(get_storage, None)
    app.dependency_overrides.pop(get_arq_pool, None)


async def _create_entry(client: AsyncClient, headers: dict[str, str]) -> dict[str, Any]:
    resp = await client.post(
        "/api/v1/entries",
        json={
            "date": "2026-07-04",
            "title": "Test Entry for Media",
            "content": {
                "type": "doc",
                "content": [{"type": "paragraph", "text": "Hello world"}],
            },
            "is_favorite": False,
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.json()
    return resp.json()


@pytest.mark.asyncio
async def test_journal_entry_media_upload_flow(
    async_client: AsyncClient,
    auth_headers: dict[str, str],
    storage: InMemoryStorage,
    arq_pool: FakeArqPool,
    db_session: AsyncSession,
) -> None:
    # 1. Create a journal entry
    entry = await _create_entry(async_client, auth_headers)
    entry_id = entry["id"]

    # 2. Request media upload presigned URL
    upload_req = await async_client.post(
        f"/api/v1/entries/{entry_id}/media/upload",
        json={
            "mime_type": "image/jpeg",
            "size": 50000,
            "media_type": "image",
            "filename": "test.jpg",
        },
        headers=auth_headers,
    )
    assert upload_req.status_code == 201, upload_req.json()
    upload_data = upload_req.json()
    assert "media_id" in upload_data
    assert "upload_url" in upload_data
    media_id = upload_data["media_id"]
    upload_url = upload_data["upload_url"]

    # Storage key has the nested journal entries pattern
    assert "/put/entries/" in upload_url

    # Retrieve media record to find storage key
    db_media = await db_session.get(Media, uuid.UUID(media_id))
    assert db_media is not None
    assert db_media.upload_status == MediaUploadStatus.PENDING

    # 3. Simulate uploading bytes to storage
    await storage.upload(db_media.storage_key, b"fake-jpeg-bytes", "image/jpeg")

    # 4. Confirm the upload
    confirm_resp = await async_client.post(
        f"/api/v1/entries/{entry_id}/media/{media_id}/confirm",
        headers=auth_headers,
    )
    assert confirm_resp.status_code == 200, confirm_resp.json()
    confirm_data = confirm_resp.json()

    # The entry now includes the media
    assert len(confirm_data["media"]) == 1
    media_response = confirm_data["media"][0]
    assert media_response["id"] == media_id
    assert media_response["upload_status"] == "uploaded"

    # Enqueued media processing job
    media_jobs = [job for job in arq_pool.enqueued if job[0] == "process_media"]
    assert len(media_jobs) == 1
    assert media_jobs[0][1] == (media_id,)

    # 5. Fetch entry and verify media ordering/urls
    get_resp = await async_client.get(
        f"/api/v1/entries/{entry_id}", headers=auth_headers
    )
    assert get_resp.status_code == 200, get_resp.json()
    get_data = get_resp.json()
    assert len(get_data["media"]) == 1
    assert get_data["media"][0]["id"] == media_id

    # 6. Detach/delete media and check storage cleanup (no stale media)
    delete_media_resp = await async_client.delete(
        f"/api/v1/entries/{entry_id}/media/{media_id}",
        headers=auth_headers,
    )
    assert delete_media_resp.status_code == 204

    # Verify media record deleted from DB
    db_session.expire_all()  # reset session cache
    db_media_deleted = await db_session.get(Media, uuid.UUID(media_id))
    assert db_media_deleted is None

    # Verify physical file deleted from storage
    exists = await storage.object_exists(db_media.storage_key)
    assert exists is False


@pytest.mark.asyncio
async def test_trashed_entry_retains_media_after_restore(
    async_client: AsyncClient,
    auth_headers: dict[str, str],
    storage: InMemoryStorage,
    db_session: AsyncSession,
) -> None:
    # 1. Create a journal entry
    entry = await _create_entry(async_client, auth_headers)
    entry_id = entry["id"]

    # 2. Upload and confirm a media asset
    upload_req = await async_client.post(
        f"/api/v1/entries/{entry_id}/media/upload",
        json={
            "mime_type": "image/jpeg",
            "size": 10000,
            "media_type": "image",
            "filename": "test.jpg",
        },
        headers=auth_headers,
    )
    media_id = upload_req.json()["media_id"]
    db_media = await db_session.get(Media, uuid.UUID(media_id))
    assert db_media is not None
    await storage.upload(db_media.storage_key, b"bytes", "image/jpeg")

    confirm_resp = await async_client.post(
        f"/api/v1/entries/{entry_id}/media/{media_id}/confirm",
        headers=auth_headers,
    )
    assert confirm_resp.status_code == 200

    # Verify it exists in storage
    assert await storage.object_exists(db_media.storage_key) is True

    # 3. Soft-delete the journal entry
    delete_resp = await async_client.delete(
        f"/api/v1/entries/{entry_id}", headers=auth_headers
    )
    assert delete_resp.status_code == 204

    assert await storage.object_exists(db_media.storage_key)
    hidden = await async_client.get(f"/api/v1/entries/{entry_id}", headers=auth_headers)
    assert hidden.status_code == 404

    trash = await async_client.get("/api/v1/entries/trash", headers=auth_headers)
    assert trash.status_code == 200
    assert [item["id"] for item in trash.json()["items"]] == [entry_id]

    restore = await async_client.post(
        f"/api/v1/entries/{entry_id}/restore", headers=auth_headers
    )
    assert restore.status_code == 204
    restored = await async_client.get(
        f"/api/v1/entries/{entry_id}", headers=auth_headers
    )
    assert restored.status_code == 200
    restored_data = restored.json()
    assert restored_data["content"] == entry["content"]
    assert restored_data["version"] == entry["version"] + 2
    assert [asset["id"] for asset in restored_data["media"]] == [media_id]
    assert await storage.object_exists(db_media.storage_key)
    empty_trash = await async_client.get("/api/v1/entries/trash", headers=auth_headers)
    assert empty_trash.json() == {"items": [], "next_cursor": None}


@pytest.mark.asyncio
@pytest.mark.parametrize("automatic", [False, True], ids=["manual", "expired"])
async def test_permanent_delete_removes_private_media_and_derived_data(
    async_client: AsyncClient,
    auth_headers: dict[str, str],
    storage: InMemoryStorage,
    db_session: AsyncSession,
    automatic: bool,
) -> None:
    from datetime import UTC, datetime, timedelta
    from unittest.mock import AsyncMock, patch

    from sqlalchemy import select, update

    from app.db.enums import SummaryScope
    from app.db.models import Day, Embedding, JournalChunk, JournalEntry, Summary
    from app.db.models.media import MediaObjectDeletion
    from app.workers.media import delete_queued_media_objects, expire_trashed_entries

    entry = await _create_entry(async_client, auth_headers)
    survivor = await _create_entry(async_client, auth_headers)
    entry_id = entry["id"]
    endpoint = f"/api/v1/entries/{entry_id}"
    assert (
        await async_client.delete(f"{endpoint}/permanent", headers=auth_headers)
    ).status_code == 404

    async def upload(attach: bool = True) -> Media:
        response = await async_client.post(
            f"{endpoint}/media/upload",
            json={
                "mime_type": "image/jpeg",
                "size": 4,
                "media_type": "image",
                "filename": "photo.jpg",
            },
            headers=auth_headers,
        )
        assert response.status_code == 201, response.text
        media = await db_session.get(Media, uuid.UUID(response.json()["media_id"]))
        assert media is not None
        await storage.upload(media.storage_key, b"jpeg", "image/jpeg")
        if attach:
            confirmed = await async_client.post(
                f"{endpoint}/media/{media.id}/confirm", headers=auth_headers
            )
            assert confirmed.status_code == 200
        return media

    private, shared, detached = (
        await upload(),
        await upload(),
        await upload(attach=False),
    )
    private.thumbnail_key = f"thumbnails/{private.storage_key}"
    await storage.upload(private.thumbnail_key, b"thumb", "image/jpeg")
    private.upload_expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db_session.flush()
    added_link = await async_client.patch(
        f"/api/v1/entries/{survivor['id']}",
        json={"version": survivor["version"], "media_ids": [str(shared.id)]},
        headers=auth_headers,
    )
    assert added_link.status_code == 200, added_link.text

    day = await db_session.get(Day, uuid.UUID(entry["day_id"]))
    assert day is not None
    chunk = JournalChunk(
        journal_entry_id=entry_id,
        chunk_index=0,
        content="Hello",
        content_hash="test",
        token_count=1,
        character_count=5,
    )
    embedding = Embedding(
        chunk=chunk,
        user_id=str(day.user_id),
        provider="mock",
        model="test",
        embedding=[0.1] * 768,
    )
    entry_summary = Summary(
        user_id=str(day.user_id),
        scope=SummaryScope.ENTRY,
        journal_entry_id=entry_id,
        content="Entry summary",
        provider="mock",
        model="test",
    )
    stale_day_summary = Summary(
        user_id=str(day.user_id),
        scope=SummaryScope.DAY,
        day_id=str(day.id),
        content="Daily summary",
        provider="mock",
        model="test",
    )
    db_session.add_all([embedding, entry_summary, stale_day_summary])
    await db_session.flush()
    private_id, detached_id, shared_id = private.id, detached.id, shared.id
    original_key, thumbnail_key, detached_key = (
        private.storage_key,
        private.thumbnail_key,
        detached.storage_key,
    )
    assert thumbnail_key is not None
    shared_key = shared.storage_key
    chunk_id, embedding_id = chunk.id, embedding.id
    entry_summary_id, daily_summary_id = entry_summary.id, stale_day_summary.id

    assert (
        await async_client.delete(endpoint, headers=auth_headers)
    ).status_code == 204
    if automatic:
        newer = await _create_entry(async_client, auth_headers)
        newer_endpoint = f"/api/v1/entries/{newer['id']}"
        assert (
            await async_client.delete(newer_endpoint, headers=auth_headers)
        ).status_code == 204
        await db_session.execute(
            update(JournalEntry)
            .where(JournalEntry.id == entry_id)
            .values(deleted_at=datetime.now(UTC) - timedelta(days=30, seconds=1))
        )
        with patch.object(db_session, "commit", new_callable=AsyncMock):
            await expire_trashed_entries({"db": db_session, "storage": storage})
        trash_ids = [
            item["id"]
            for item in (
                await async_client.get("/api/v1/entries/trash", headers=auth_headers)
            ).json()["items"]
        ]
        assert newer["id"] in trash_ids
        assert entry_id not in trash_ids
    else:
        purge = await async_client.delete(f"{endpoint}/permanent", headers=auth_headers)
        assert purge.status_code == 204, purge.text
    assert (
        await async_client.post(f"{endpoint}/restore", headers=auth_headers)
    ).status_code == 404
    db_session.expire_all()
    assert await db_session.get(JournalEntry, uuid.UUID(entry_id)) is None
    assert await db_session.get(JournalChunk, chunk_id) is None
    assert await db_session.get(Embedding, embedding_id) is None
    assert await db_session.get(Summary, entry_summary_id) is None
    assert await db_session.get(Summary, daily_summary_id) is None
    assert await db_session.get(Media, private_id) is None
    assert await db_session.get(Media, detached_id) is None
    assert await db_session.get(Media, shared_id) is not None
    surviving = await async_client.get(
        f"/api/v1/entries/{survivor['id']}", headers=auth_headers
    )
    assert [item["id"] for item in surviving.json()["media"]] == [str(shared_id)]

    # Storage removal retries without losing the queued key after a transient failure.
    delete_object = storage.delete

    async def flaky_delete(key: str) -> None:
        if key == original_key:
            raise OSError("Storage unavailable")
        await delete_object(key)

    context = {"db": db_session, "storage": storage}
    with (
        patch.object(db_session, "commit", new_callable=AsyncMock),
        patch.object(storage, "delete", flaky_delete),
    ):
        await delete_queued_media_objects(context)
    await db_session.flush()
    assert not await storage.object_exists(thumbnail_key)
    assert await storage.object_exists(original_key)
    assert await storage.object_exists(detached_key)  # upload URL still valid
    assert await db_session.get(MediaObjectDeletion, original_key) is not None

    await db_session.execute(
        update(MediaObjectDeletion).values(not_before=datetime.now(UTC))
    )
    with patch.object(db_session, "commit", new_callable=AsyncMock):
        await delete_queued_media_objects(context)
    await db_session.flush()
    assert not await storage.object_exists(original_key)
    assert not await storage.object_exists(detached_key)
    assert await storage.object_exists(shared_key)
    assert not (await db_session.scalars(select(MediaObjectDeletion))).all()


@pytest.mark.asyncio
async def test_editor_upload_undo_redo_and_orphan_cleanup(
    async_client: AsyncClient,
    auth_headers: dict[str, str],
    storage: InMemoryStorage,
    db_session: AsyncSession,
) -> None:
    from datetime import UTC, datetime, timedelta
    from unittest.mock import AsyncMock, patch

    from app.db.models.media import MediaObjectDeletion
    from app.workers.media import clean_stale_media, delete_queued_media_objects

    entry = await _create_entry(async_client, auth_headers)
    endpoint = f"/api/v1/entries/{entry['id']}"
    requested = await async_client.post(
        f"{endpoint}/media/upload",
        json={
            "mime_type": "image/jpeg",
            "size": 4,
            "media_type": "image",
            "filename": "photo.jpg",
        },
        headers=auth_headers,
    )
    media_id = requested.json()["media_id"]
    asset = await db_session.get(Media, uuid.UUID(media_id))
    assert asset is not None
    key = asset.storage_key
    await storage.upload(key, b"jpeg", "image/jpeg")

    # A confirmation arriving after Undo leaves no link, but starts the lease.
    confirmed = await async_client.post(
        f"{endpoint}/media/{media_id}/confirm?attach=false", headers=auth_headers
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["media"][0]["id"] == media_id
    assert (await async_client.get(endpoint, headers=auth_headers)).json()[
        "media"
    ] == []
    await db_session.refresh(asset)
    assert asset.orphaned_at is not None

    context = {"db": db_session, "storage": storage}
    with patch.object(db_session, "commit", new_callable=AsyncMock):
        await clean_stale_media(context)
    assert await storage.object_exists(key)

    async def save(media_ids: list[str]) -> None:
        nonlocal entry
        response = await async_client.patch(
            endpoint,
            json={"version": entry["version"], "media_ids": media_ids},
            headers=auth_headers,
        )
        assert response.status_code == 200, response.text
        entry = response.json()

    await save([media_id])
    await db_session.refresh(asset)
    assert asset.orphaned_at is None
    await save([])
    await db_session.refresh(asset)
    assert asset.orphaned_at is not None

    # Redo relinks the original upload even if its former deadline was due.
    asset.orphaned_at = datetime.now(UTC) - timedelta(hours=25)
    await db_session.flush()
    await save([media_id])
    await db_session.refresh(asset)
    assert asset.orphaned_at is None

    # A trashed entry remains a reference even if a cleanup marker exists.
    assert (
        await async_client.delete(endpoint, headers=auth_headers)
    ).status_code == 204
    asset.orphaned_at = datetime.now(UTC) - timedelta(hours=25)
    await db_session.flush()
    with patch.object(db_session, "commit", new_callable=AsyncMock):
        await clean_stale_media(context)
    assert await storage.object_exists(key)
    assert (
        await async_client.post(f"{endpoint}/restore", headers=auth_headers)
    ).status_code == 204
    entry = (await async_client.get(endpoint, headers=auth_headers)).json()

    # A later Undo gets a new grace period and cleanup survives leaving the editor.
    await save([])
    await db_session.refresh(asset)
    assert asset.orphaned_at is not None
    assert asset.orphaned_at > datetime.now(UTC) - timedelta(minutes=1)
    asset.orphaned_at = datetime.now(UTC) - timedelta(hours=25)
    asset.upload_expires_at = datetime.now(UTC) - timedelta(minutes=1)
    await db_session.flush()
    with patch.object(db_session, "commit", new_callable=AsyncMock):
        await clean_stale_media(context)
        await db_session.flush()
        assert await db_session.get(Media, uuid.UUID(media_id)) is None
        assert await db_session.get(MediaObjectDeletion, key) is not None
        await delete_queued_media_objects(context)
    assert not await storage.object_exists(key)


@pytest.mark.asyncio
async def test_expiration_rechecks_restored_and_retrashed_entries(
    async_client: AsyncClient,
    auth_headers: dict[str, str],
    storage: InMemoryStorage,
    db_session: AsyncSession,
) -> None:
    from datetime import UTC, datetime, timedelta
    from unittest.mock import AsyncMock, patch

    from sqlalchemy import update

    from app.db.models import Day, JournalEntry
    from app.db.repositories.journal import JournalRepository
    from app.workers.media import expire_trashed_entries

    entry = await _create_entry(async_client, auth_headers)
    endpoint = f"/api/v1/entries/{entry['id']}"
    assert (
        await async_client.delete(endpoint, headers=auth_headers)
    ).status_code == 204
    await db_session.execute(
        update(JournalEntry)
        .where(JournalEntry.id == entry["id"])
        .values(deleted_at=datetime.now(UTC) - timedelta(days=31))
    )
    day = await db_session.get(Day, uuid.UUID(entry["day_id"]))
    assert day is not None
    listed = await JournalRepository(db_session).list_expired_trash(
        datetime.now(UTC) - timedelta(days=30), 100
    )
    assert listed == [(day.user_id, uuid.UUID(entry["id"]))]

    assert (
        await async_client.post(f"{endpoint}/restore", headers=auth_headers)
    ).status_code == 204
    context = {"db": db_session, "storage": storage}
    with (
        patch.object(
            JournalRepository, "list_expired_trash", new=AsyncMock(return_value=listed)
        ),
        patch.object(db_session, "rollback", new_callable=AsyncMock),
    ):
        await expire_trashed_entries(context)
        assert (
            await async_client.get(endpoint, headers=auth_headers)
        ).status_code == 200

        assert (
            await async_client.delete(endpoint, headers=auth_headers)
        ).status_code == 204
        await expire_trashed_entries(context)
        in_trash = await async_client.get("/api/v1/entries/trash", headers=auth_headers)
        assert [item["id"] for item in in_trash.json()["items"]] == [entry["id"]]
