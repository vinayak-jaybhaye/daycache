# API Reference

> Source of truth: [`apps/api/app/api/v1/`](../apps/api/app/api/v1/), [`apps/api/app/modules/`](../apps/api/app/modules/)
>
> All endpoints are prefixed with `/api/v1`. Authentication is via HTTP-only session cookie (`daycache_session`) unless noted otherwise.

---

## Table of Contents

1. [Health & Readiness](#1-health--readiness)
2. [Authentication](#2-authentication)
3. [Users & Profile](#3-users--profile)
4. [Settings](#4-settings)
5. [Journal Entries](#5-journal-entries)
6. [Days (Calendar Context)](#6-days-calendar-context)
7. [Moods](#7-moods)
8. [Tags](#8-tags)
9. [Collections](#9-collections)
10. [Search](#10-search)
11. [AI Summaries](#11-ai-summaries)
12. [Recall](#12-recall)
13. [Reflect](#13-reflect)
14. [Personas](#14-personas)
15. [Entry Media Uploads](#15-entry-media-uploads)
16. [Error Response Format](#16-error-response-format)

---

## 1. Health & Readiness

No authentication required.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/health` | Liveness probe — returns immediately, no I/O |
| `GET` | `/api/v1/ready` | Readiness probe — checks PostgreSQL connectivity |

### `GET /api/v1/health`

**Response `200`:**
```json
{
  "status": "ok",
  "version": "0.1.0",
  "env": "development"
}
```

### `GET /api/v1/ready`

**Response `200`:**
```json
{
  "status": "ready",
  "checks": { "database": "ok" }
}
```

**Response `503`** (infrastructure unavailable):
```json
{
  "status": "unavailable",
  "checks": { "database": "error" }
}
```

> **Note**: Redis and storage backend readiness checks are not yet implemented (marked as future in the codebase).

---

## 2. Authentication

> Source: [`api/v1/auth.py`](../apps/api/app/api/v1/auth.py), [`modules/auth/`](../apps/api/app/modules/auth/)

Authentication uses **HTTP-only cookie-based sessions** — no JWT. Sessions are tied to a Device → User chain.

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `POST` | `/api/v1/auth/register` | ✗ | Register a new email/password account |
| `POST` | `/api/v1/auth/login` | ✗ | Authenticate and establish a session cookie |
| `POST` | `/api/v1/auth/logout` | ✓ | Revoke current session and clear cookie |
| `GET` | `/api/v1/auth/me` | ✓ | Return authenticated user profile |
| `GET` | `/api/v1/auth/sessions` | ✓ | List all active sessions for the user |
| `GET` | `/api/v1/auth/devices` | ✓ | List all devices with grouped sessions |
| `DELETE` | `/api/v1/auth/sessions/{session_id}` | ✓ | Revoke a specific session |
| `DELETE` | `/api/v1/auth/sessions` | ✓ | Revoke all sessions except current |

### `POST /api/v1/auth/register`

**Request Body:**
```json
{
  "email": "user@example.com",
  "password": "securepassword",
  "display_name": "Jane Doe",
  "installation_id": "browser-uuid",
  "device_name": "Chrome on macOS",
  "platform": "web"
}
```

**Response `201`:** `UserResponse` — user profile object.

**Errors:**
- `409 CONFLICT` — Email already registered.

### `POST /api/v1/auth/login`

**Request Body:**
```json
{
  "email": "user@example.com",
  "password": "securepassword",
  "installation_id": "browser-uuid",
  "device_name": "Chrome on macOS",
  "platform": "web"
}
```

**Response `200`:** `UserResponse` + `Set-Cookie: daycache_session=<token>; HttpOnly; Path=/`

**Cookie Configuration:**
- `HttpOnly`: Always true
- `Secure`: True only in `production` environment
- `SameSite`: Configurable (default: `lax`)
- `Domain`: Configurable (default: none)
- `Expires`: `SESSION_TTL` (default: 30 days)

**Errors:**
- `401 UNAUTHORIZED` — Invalid credentials.

### `POST /api/v1/auth/logout`

**Response `204`:** No content. Cookie cleared.

---

## 3. Users & Profile

> Source: [`api/v1/users.py`](../apps/api/app/api/v1/users.py), [`modules/users/`](../apps/api/app/modules/users/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/users/me` | Get full user profile with avatar URL |
| `PATCH` | `/api/v1/users/me` | Update display name, email, or password |
| `DELETE` | `/api/v1/users/me` | Soft-delete account and revoke all sessions |
| `POST` | `/api/v1/users/me/avatar` | Request presigned URL for avatar upload |
| `POST` | `/api/v1/users/me/avatar/confirm` | Confirm avatar upload, trigger processing |
| `DELETE` | `/api/v1/users/me/avatar` | Remove current avatar |
| `GET` | `/api/v1/users/me/settings` | Get user application settings |
| `PATCH` | `/api/v1/users/me/settings` | Update user application settings |

### `PATCH /api/v1/users/me`

**Request Body** (all fields optional):
```json
{
  "display_name": "New Name",
  "email": "new@example.com",
  "current_password": "old",
  "new_password": "new"
}
```

### `POST /api/v1/users/me/avatar`

**Request Body:**
```json
{
  "mime_type": "image/jpeg",
  "size": 204800
}
```

**Response `201`:**
```json
{
  "media_id": "uuid",
  "upload_url": "https://presigned-put-url...",
  "upload_expires_at": "2026-07-29T16:15:00Z"
}
```

The client must PUT the image bytes to `upload_url`, then call `POST /me/avatar/confirm`.

---

## 4. Settings

> Source: [`api/v1/settings.py`](../apps/api/app/api/v1/settings.py), [`modules/settings/`](../apps/api/app/modules/settings/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/settings` | Get user preferences |
| `PATCH` | `/api/v1/settings` | Update user preferences |

> **Note**: Settings are also accessible via `/api/v1/users/me/settings` (documented in [§3 Users](#3-users--profile)). Both paths invoke the same `SettingsService` and return identical responses. `/api/v1/settings` is the canonical endpoint.

### Settings Fields

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `locale` | string | `en-US` | User locale |
| `timezone` | string | `UTC` | IANA timezone |
| `theme` | string | `system` | UI theme |
| `week_starts_on` | integer (0–6) | `1` (Monday) | Calendar week start day |
| `default_reminder_time` | time \| null | null | Daily reminder time |
| `ai_enabled` | boolean | `true` | Enable AI features |
| `editor_font` | string | `inter` | Editor font family |
| `content_language` | string | `en` | Content language code |
| `ai_persona_name` | string | `Mira` | Active AI persona (one of: Mira, Sage, Echo, Jour, Nova, Cache) |

---

## 5. Journal Entries

> Source: [`api/v1/journal.py`](../apps/api/app/api/v1/journal.py), [`modules/journal/`](../apps/api/app/modules/journal/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/entries` | Create a new journal entry |
| `GET` | `/api/v1/entries` | List entries with keyset pagination |
| `GET` | `/api/v1/entries/{id}` | Get a specific entry by ID |
| `PATCH` | `/api/v1/entries/{id}` | Update entry content or title |
| `DELETE` | `/api/v1/entries/{id}` | Soft-delete an entry |

### `POST /api/v1/entries`

**Request Body:**
```json
{
  "date": "2026-07-29",
  "title": "A great day",
  "content": { "type": "doc", "content": [...] },
  "content_text": "Plain text version for search"
}
```

Content uses **Tiptap JSON schema** (ProseMirror-based rich text).

On creation, the API automatically:
1. Resolves or creates the `Day` aggregate for the given date.
2. Computes `word_count` and `content_hash`.
3. Generates a `search_vector` (tsvector) for full-text search.
4. Enqueues an embedding generation job to `embedding_queue`.

**Response `201`:** `JournalEntryResponse`

### `GET /api/v1/entries`

**Query Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `limit` | int (1–100) | 20 | Page size |
| `cursor` | string \| null | null | Base64 keyset pagination cursor |
| `collection_id` | UUID \| null | null | Filter by collection |
| `tag_id` | UUID \| null | null | Filter by tag |
| `date` | date \| null | null | Filter by calendar date |
| `is_favorite` | bool \| null | null | Filter favorites |

**Response `200`:** `PaginatedJournalEntriesResponse` with `items`, `next_cursor`, `has_more`.

### `PATCH /api/v1/entries/{id}`

Uses **optimistic locking** via a `version` column. The client must send the current `version`; if it doesn't match, a `409 CONFLICT` is returned (handled via SQLAlchemy's `StaleDataError`).

If content text changes, a new embedding job is enqueued.

### Sub-Resources

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/entries/{id}/tags` | Associate a tag |
| `DELETE` | `/api/v1/entries/{id}/tags/{tag_id}` | Dissociate a tag |
| `POST` | `/api/v1/entries/{id}/moods` | Associate a mood with intensity |
| `DELETE` | `/api/v1/entries/{id}/moods/{mood_id}` | Dissociate a mood |
| `POST` | `/api/v1/entries/{id}/media/upload` | Request presigned upload URL |
| `POST` | `/api/v1/entries/{id}/media/{media_id}/confirm` | Confirm upload |
| `DELETE` | `/api/v1/entries/{id}/media/{media_id}` | Remove media |

---

## 6. Days (Calendar Context)

> Source: [`api/v1/journal.py`](../apps/api/app/api/v1/journal.py) (days_router)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/days?start_date=...&end_date=...` | List day metadata for a date range |
| `GET` | `/api/v1/days/{date}` | Get or create day aggregate by date |
| `PATCH` | `/api/v1/days/{date}` | Update weather or location metadata |

Days are auto-created when a journal entry is created for a given date. Weather and location are stored as JSONB.

---

## 7. Moods

> Source: [`api/v1/journal.py`](../apps/api/app/api/v1/journal.py) (moods_router)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/moods` | List all predefined mood definitions |

Moods are system-defined (not per-user). Each `EntryMood` association carries an `intensity` score between 1 and 10.

---

## 8. Tags

> Source: [`api/v1/tags.py`](../apps/api/app/api/v1/tags.py), [`modules/tags/`](../apps/api/app/modules/tags/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/tags` | Create a new tag |
| `GET` | `/api/v1/tags` | List all user tags |
| `GET` | `/api/v1/tags/{id}` | Get tag by ID |
| `PATCH` | `/api/v1/tags/{id}` | Update tag name or color |
| `DELETE` | `/api/v1/tags/{id}` | Delete a tag |

Tag names are enforced lowercase via a database `CHECK` constraint. Unique per user.

---

## 9. Collections

> Source: [`api/v1/collections.py`](../apps/api/app/api/v1/collections.py), [`modules/collections/`](../apps/api/app/modules/collections/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/v1/collections` | Create a collection |
| `GET` | `/api/v1/collections` | List all user collections |
| `GET` | `/api/v1/collections/{id}` | Get collection details |
| `PATCH` | `/api/v1/collections/{id}` | Update collection metadata |
| `DELETE` | `/api/v1/collections/{id}` | Delete a collection |
| `POST` | `/api/v1/collections/{id}/entries` | Add an entry (idempotent) |
| `DELETE` | `/api/v1/collections/{id}/entries/{entry_id}` | Remove an entry (idempotent) |

Collection names are enforced lowercase. Collections support pinning (`is_pinned`) and optional icon/description.

---

## 10. Search

> Source: [`api/v1/search.py`](../apps/api/app/api/v1/search.py), [`modules/search/`](../apps/api/app/modules/search/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/search` | Search journal entries |

### Query Parameters

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `q` | string | **required** | Search query |
| `mode` | `instant` \| `semantic` \| `hybrid` | `hybrid` | Search strategy |
| `limit` | int (1–100) | 20 | Max results |
| `skip` | int (≥0) | 0 | Pagination offset |

### Search Modes

- **`instant`** — Full-text search using PostgreSQL `tsvector` + `pg_trgm` trigram matching.
- **`semantic`** — Vector similarity search using pgvector `ivfflat` index with cosine distance.
- **`hybrid`** — Combines both instant and semantic results with score fusion.

---

## 11. AI Summaries

> Source: [`api/v1/ai.py`](../apps/api/app/api/v1/ai.py), [`modules/ai/`](../apps/api/app/modules/ai/)

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/ai/summaries/entry/{entry_id}` | Get/generate entry summary |
| `GET` | `/api/v1/ai/summaries/day/{date}` | Get/generate daily summary |
| `GET` | `/api/v1/ai/summaries/week/{target_date}` | Get/generate weekly summary (ISO week) |
| `GET` | `/api/v1/ai/summaries/month/{year}/{month}` | Get/generate monthly summary |
| `GET` | `/api/v1/ai/summaries/year/{year}` | Get/generate yearly summary |

Summaries are **generated on-the-fly** when first requested or when content has changed (detected via `content_hash` comparison). They include:
- `content` — Main summary text
- `highlights` — Key highlights (JSON array)
- `challenges` — Challenges identified (JSON array)
- `themes` — Recurring themes (JSON array)
- `mood_analysis` — Mood analysis (JSON object)

**Yearly summary special case**: Summaries for the current year are **not** generated on-the-fly. They are only available if pre-generated by the AI Worker cron job (runs January 1st for the previous year).

**Errors:**
- `404 NOT_FOUND` — Entry/day not found or no summary available.
- `422 UNPROCESSABLE_ENTITY` — Entry has no text content.

---

## 12. Recall

> Source: [`modules/recall/router.py`](../apps/api/app/modules/recall/router.py), [`modules/recall/service.py`](../apps/api/app/modules/recall/service.py)

Recall is a **RAG-based Q&A system** — it performs vector search across journal entries and uses an LLM to synthesize answers.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/recall/session` | Get recall session metadata |
| `GET` | `/api/v1/recall/messages` | Get message history (paginated) |
| `POST` | `/api/v1/recall/messages` | Send query, stream answer via SSE |
| `DELETE` | `/api/v1/recall/messages/{message_id}` | Delete a message pair |
| `DELETE` | `/api/v1/recall/messages?date=YYYY-MM-DD` | Delete all messages for a date |

### `POST /api/v1/recall/messages`

**Request Body:**
```json
{ "content": "Where did I go on vacation last year?" }
```

**Response `200`:** `StreamingResponse` with `text/event-stream` media type.

One Recall session per user, created on first interaction. Message roles are `user` or `assistant`. Deleting a user message also deletes its paired assistant response.

### Query Parameters for `GET /messages`

| Parameter | Type | Description |
|-----------|------|-------------|
| `date` | date \| null | Filter by calendar date |
| `before` | datetime \| null | Pagination cursor (timestamptz) |
| `limit` | int (1–100, default 50) | Page size |

---

## 13. Reflect

> Source: [`modules/reflect/router.py`](../apps/api/app/modules/reflect/router.py), [`modules/reflect/service.py`](../apps/api/app/modules/reflect/service.py)

Reflect is a **conversational journaling companion** — it chats naturally with the user and automatically compiles conversations into journal entries.

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/v1/reflect/messages` | Get message history (paginated) |
| `GET` | `/api/v1/reflect/today` | Get today's messages |
| `POST` | `/api/v1/reflect/messages` | Send message, stream response via SSE |

### `POST /api/v1/reflect/messages`

**Request Body:**
```json
{ "content": "Today was quite a busy day at work." }
```

**Response `200`:** `StreamingResponse` with `text/event-stream` media type.

One Reflect session per user. Messages are scoped by date. After sufficient conversation (evaluated by the AI Worker), the system auto-generates a journal entry from the conversation.

---

## 14. Personas

> Source: [`api/v1/personas.py`](../apps/api/app/api/v1/personas.py), [`services/llm/personas.py`](../apps/api/app/services/llm/personas.py)

| Method | Endpoint | Auth | Description |
|--------|----------|------|-------------|
| `GET` | `/api/v1/personas` | ✓ | List available AI personas |

**Response `200`:**
```json
{
  "personas": [
    { "name": "Mira", "tagline": "Warm and empathetic" },
    { "name": "Sage", "tagline": "Calm and philosophical" },
    { "name": "Echo", "tagline": "Curious and playful" },
    { "name": "Jour", "tagline": "Quiet and poetic" },
    { "name": "Nova", "tagline": "Bright and encouraging" },
    { "name": "Cache", "tagline": "Chaotic and unforgettable" }
  ],
  "default": "Mira"
}
```

Personas define the personality injected into the Reflect system prompt.

---

## 15. Entry Media Uploads

> Source: [`api/v1/journal.py`](../apps/api/app/api/v1/journal.py) (entries_router media endpoints)

Media upload follows a **presigned URL pattern** (mirrors S3 workflow in both local and production):

1. **Request upload** → `POST /api/v1/entries/{id}/media/upload`
2. **Client uploads** directly to the presigned PUT URL (bypasses API)
3. **Confirm upload** → `POST /api/v1/entries/{id}/media/{media_id}/confirm`
4. **Background processing** extracts metadata, generates thumbnail, computes blurhash

### `POST /api/v1/entries/{id}/media/upload`

**Request Body:**
```json
{
  "mime_type": "image/jpeg",
  "size": 2048000,
  "media_type": "image"
}
```

**Response `201`:**
```json
{
  "media_id": "uuid",
  "upload_url": "https://presigned-put-url...",
  "upload_expires_at": "2026-07-29T16:15:00Z"
}
```

**Constraints:**
- Max file size: 50 MB (`MEDIA_MAX_SIZE`)
- Upload URL TTL: 300 seconds (`MEDIA_UPLOAD_TTL`)
- Signed read URL TTL: 3600 seconds (`MEDIA_READ_URL_TTL`)
- Supported types: `image`, `video`

---

## 16. Error Response Format

All errors follow a consistent envelope:

```json
{
  "error": "NOT_FOUND",
  "detail": "Entry not found.",
  "request_id": "a1b2c3d4-..."
}
```

### Error Codes

| HTTP Status | Code | Trigger |
|-------------|------|---------|
| `401` | `UNAUTHORIZED` | Missing/invalid/expired session |
| `403` | `FORBIDDEN` | Insufficient permissions |
| `404` | `NOT_FOUND` | Resource not found |
| `409` | `CONFLICT` | Duplicate resource or optimistic lock violation |
| `410` | `GONE` | Resource no longer available (expired upload) |
| `422` | `UNPROCESSABLE` | Business rule violation |
| `422` | `VALIDATION_ERROR` | Request schema validation failure |
| `500` | `INTERNAL_ERROR` | Unhandled server error |

Validation errors include an additional `errors` array:
```json
{
  "error": "VALIDATION_ERROR",
  "detail": "Request validation failed.",
  "errors": [
    { "field": "body → email", "msg": "value is not a valid email address" }
  ],
  "request_id": "..."
}
```
