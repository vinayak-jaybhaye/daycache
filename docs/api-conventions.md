# API Conventions

> Source of truth: [`apps/api/app/exceptions/`](../apps/api/app/exceptions/), [`apps/api/app/middleware/`](../apps/api/app/middleware/), [`apps/api/app/api/`](../apps/api/app/api/)

---

## 1. URL Structure

All API endpoints are prefixed with `/api/v1/`:

```
/api/v1/{resource}
/api/v1/{resource}/{id}
/api/v1/{resource}/{id}/{sub-resource}
```

Resource names are **plural** (e.g., `entries`, `tags`, `collections`, `sessions`).

---

## 2. HTTP Methods

| Method | Purpose | Typical Status |
|--------|---------|---------------|
| `GET` | Retrieve resources | `200 OK` |
| `POST` | Create a resource | `201 Created` |
| `PATCH` | Partial update | `200 OK` |
| `DELETE` | Remove a resource | `204 No Content` |

`PUT` is not used. All updates are partial via `PATCH`.

---

## 3. Error Envelope

Every error response follows a consistent JSON envelope:

```json
{
  "error": "NOT_FOUND",
  "detail": "Entry not found.",
  "request_id": "a1b2c3d4-e5f6-7890-abcd-ef1234567890"
}
```

| Field | Type | Description |
|-------|------|-------------|
| `error` | string | Machine-readable error code (uppercase, underscore-separated) |
| `detail` | string | Human-readable message |
| `request_id` | string | Correlation ID (from `X-Request-ID` header or auto-generated) |

### Validation Errors

Validation failures include an additional `errors` array:

```json
{
  "error": "VALIDATION_ERROR",
  "detail": "Request validation failed.",
  "errors": [
    { "field": "body → email", "msg": "value is not a valid email address" },
    { "field": "body → password", "msg": "String should have at least 8 characters" }
  ],
  "request_id": "..."
}
```

### Error Code Reference

| HTTP Status | Code | When |
|-------------|------|------|
| `401` | `UNAUTHORIZED` | Missing or invalid session cookie |
| `403` | `FORBIDDEN` | Insufficient permissions |
| `404` | `NOT_FOUND` | Resource not found |
| `409` | `CONFLICT` | Duplicate resource or optimistic lock violation |
| `410` | `GONE` | Resource expired (e.g., upload URL) |
| `422` | `UNPROCESSABLE` | Business rule violation |
| `422` | `VALIDATION_ERROR` | Pydantic schema validation failure |
| `500` | `INTERNAL_ERROR` | Unhandled server error |

---

## 4. Pagination

### Keyset Pagination (Journal Entries)

The primary list endpoint (`GET /entries`) uses **keyset pagination** with opaque cursors:

```json
{
  "items": [...],
  "next_cursor": "base64-encoded-cursor-string",
  "has_more": true
}
```

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `limit` | int | 20 | Page size (1–100) |
| `cursor` | string | null | Opaque cursor from `next_cursor` of previous response |

### Timestamp Cursor Pagination (Recall/Reflect Messages)

Message endpoints use a `before` timestamp cursor:

| Parameter | Type | Description |
|-----------|------|-------------|
| `before` | datetime | Return messages created before this timestamp |
| `limit` | int (1–100) | Page size |
| `date` | date | Filter to a specific calendar day |

### Offset Pagination (Search)

Search uses classic `skip`/`limit`:

| Parameter | Type | Default |
|-----------|------|---------|
| `skip` | int | 0 |
| `limit` | int | 20 |

---

## 5. Response Correlation

Every response includes an `X-Request-ID` header that correlates to:
- The access log entry for the request
- Any error response `request_id` field
- Exception handler log entries

Clients can supply their own `X-Request-ID` in the request header; otherwise one is auto-generated.

---

## 6. Authentication

All endpoints require authentication via `daycache_session` HTTP-only cookie unless explicitly marked as public.

Public endpoints:
- `GET /api/v1/health`
- `GET /api/v1/ready`
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`

---

## 7. Streaming Responses

Recall and Reflect message endpoints return `StreamingResponse` with:
- Content-Type: `text/event-stream`
- Cache-Control: `no-cache`
- Connection: `keep-alive`

The client should consume these via the [EventSource API](https://developer.mozilla.org/en-US/docs/Web/API/EventSource) or equivalent SSE client.

---

## 8. Naming Conventions

| Context | Convention | Example |
|---------|-----------|---------|
| URL paths | lowercase, plural, single-word segments | `/api/v1/entries`, `/api/v1/collections` |
| Query params | snake_case | `?start_date=2026-01-01` |
| Request/Response fields | snake_case | `content_text`, `is_favorite` |
| Error codes | UPPER_SNAKE_CASE | `NOT_FOUND`, `VALIDATION_ERROR` |
| Database columns | snake_case | `created_at`, `user_id` |
| Python modules | snake_case | `journal.py`, `arq_settings.py` |

> **Note**: Multi-word resource names use compound paths via sub-routing (e.g., AI summaries are at `/api/v1/ai/summaries/{scope}`, not `/api/v1/ai-summaries`).

---

## 9. Soft Delete

Soft-deleted resources (entries, users) are excluded from all queries by default. They are never returned to the API. Soft delete uses a `deleted_at` timestamp column.

---

## 10. Optimistic Locking

Journal entries use a `version` integer column:
- Client must include current `version` when updating
- If the version doesn't match, SQLAlchemy raises `StaleDataError`
- The global handler converts this to `409 CONFLICT` with message "The entry has been updated by another client."
