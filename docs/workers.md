# Background Workers

> Source of truth: [`apps/api/app/workers/`](../apps/api/app/workers/), [`apps/api/app/modules/ai/tasks.py`](../apps/api/app/modules/ai/tasks.py), [`apps/api/app/modules/reflect/tasks.py`](../apps/api/app/modules/reflect/tasks.py)

DayCache uses **ARQ** (async Redis queue) for background task processing. Three independent worker processes consume from dedicated queues.

---

## 1. Worker Architecture

```mermaid
graph LR
    subgraph "FastAPI API Server"
        API[Route Handlers]
    end

    subgraph "Redis 7"
        MQ[media_processing_queue]
        EQ[embedding_queue]
        AQ[ai_queue]
    end

    subgraph "Worker Processes"
        MW[Media Worker<br/>max_jobs=10]
        EW[Embedding Worker<br/>max_jobs=10]
        AW[AI Worker<br/>max_jobs=10]
    end

    API -->|enqueue| MQ
    API -->|enqueue| EQ
    API -->|enqueue| AQ

    MQ --> MW
    EQ --> EW
    AQ --> AW
```

---

## 2. Worker Configuration

> Source: [`workers/arq_settings.py`](../apps/api/app/workers/arq_settings.py)

| Worker Class | Queue Name | Max Concurrent Jobs | Functions |
|-------------|------------|---------------------|-----------|
| `MediaWorkerSettings` | `media_processing_queue` | 10 | `process_media` |
| `EmbeddingWorkerSettings` | `embedding_queue` | 10 | `process_journal_entry_embeddings` |
| `AIWorkerSettings` | `ai_queue` | 10 | `generate_entry_summary_task`, `generate_day_summary_task`, `generate_weekly_summaries_task`, `generate_monthly_summaries_task`, `generate_yearly_summaries_task`, `evaluate_reflect_entry` |

### Worker Lifecycle

All three workers share the same lifecycle hooks:

| Hook | Action |
|------|--------|
| `on_startup` | Create SQLAlchemy engine, `async_sessionmaker`, and storage backend |
| `on_shutdown` | Dispose the database engine |
| `on_job_start` | Create a new `AsyncSession` in `ctx["db"]` |
| `on_job_end` | Close the session |

---

## 3. Starting Workers

```bash
# Individual workers
make dev.worker.media
make dev.worker.embedding
make dev.worker.ai

# All three in parallel
make dev.workers

# All workers + API + web in parallel
make dev.all
```

Direct commands:
```bash
cd apps/api && uv run arq app.workers.arq_settings.MediaWorkerSettings
cd apps/api && uv run arq app.workers.arq_settings.EmbeddingWorkerSettings
cd apps/api && uv run arq app.workers.arq_settings.AIWorkerSettings
```

For horizontal scaling, launch multiple processes of the same worker type.

---

## 4. Media Worker

> Source: [`workers/media.py`](../apps/api/app/workers/media.py)

### `process_media(ctx, media_id: str)`

Processes a confirmed media upload:

1. **Download** original from object storage
2. **Validate MIME** — magic bytes vs. declared MIME type (JPEG, PNG, GIF, WEBP)
3. **Extract dimensions** — width/height via Pillow (images only)
4. **Compute blurhash** — 4×3 components for placeholder rendering
5. **Generate thumbnail** — 400px max, JPEG at quality 85, stored at `thumbnails/{storage_key}`
6. **Persist results** — mark `processing_status=COMPLETED`

#### Idempotency & Crash Recovery

| Scenario | Behavior |
|----------|----------|
| Record already `COMPLETED` | Exit immediately |
| Record not `UPLOADED` | Exit with warning log |
| Concurrent workers race | Compare-and-swap (CAS) on `PENDING → PROCESSING`; only one claims |
| Worker crashes mid-processing | Status stays `PROCESSING`; re-entry is allowed on retry |
| Temporary failure (S3 timeout) | Marks `FAILED`, commits, re-raises for ARQ retry |
| Permanent failure (corrupt file) | ARQ retries up to 5 times, then drops; DB stays `FAILED` |
| Hard crash (SIGKILL/OOM) | DB stuck at `PROCESSING`; `clean_stale_media` cron marks as `FAILED` after 1 hour |

### `clean_stale_media(ctx)` — Cron Job

Runs **every 10 minutes** (0, 10, 20, 30, 40, 50):

1. **Sweep stale pending uploads** — Deletes expired `PENDING` records and their storage objects
2. **Sweep stuck processing** — After 1 hour, checks if ARQ job still exists in Redis; marks `FAILED` if job is `not_found`

---

## 5. Embedding Worker

> Source: [`workers/embedding.py`](../apps/api/app/workers/embedding.py), [`modules/embeddings/service.py`](../apps/api/app/modules/embeddings/service.py)

### `process_journal_entry_embeddings(ctx, entry_id: str, version: int)`

Triggered when a journal entry is created or its content is updated:

1. Load entry by ID and verify `version` matches (optimistic lock)
2. Mark `embedding_status=PROCESSING`
3. Chunk the `content_text` into paragraph-aware segments
4. Compute `content_hash` per chunk
5. Upsert `JournalChunk` records (skip unchanged chunks)
6. Generate 768-dimensional embeddings via the configured provider
7. Upsert `Embedding` records
8. Mark `embedding_status=COMPLETED`

The version parameter prevents stale embedding generation for superseded content.

---

## 6. AI Worker

> Source: [`modules/ai/tasks.py`](../apps/api/app/modules/ai/tasks.py), [`modules/reflect/tasks.py`](../apps/api/app/modules/reflect/tasks.py)

### On-Demand Tasks (enqueued by API)

| Task | Trigger |
|------|---------|
| `generate_entry_summary_task` | API request for entry summary |
| `generate_day_summary_task` | API request for daily summary |
| `evaluate_reflect_entry` | After Reflect message, checks if conversation is ready to compile into journal entry |

### Scheduled Cron Jobs

| Task | Schedule | Description |
|------|----------|-------------|
| `generate_weekly_summaries_task` | Every Monday at 00:00 | Generates weekly summaries for all users |
| `generate_monthly_summaries_task` | 1st of each month at 00:00 | Generates monthly summaries for all users |
| `generate_yearly_summaries_task` | January 1st at 00:00 | Generates yearly summaries for all users (previous year) |

---

## 7. Job Enqueueing

Jobs are enqueued from API route handlers using the `ArqRedis` pool:

```python
await arq_pool.enqueue_job(
    "process_journal_entry_embeddings",
    str(entry.id),
    entry.version,
    _queue_name="embedding_queue",
)
```

Job enqueueing failures are **silently suppressed** (`contextlib.suppress(Exception)`) to avoid blocking the user request if Redis is temporarily unavailable.
