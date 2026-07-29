# Design Decisions, Trade-offs & Known Issues

> This document records architectural decisions, trade-offs, limitations, and known issues identified from the codebase. Every statement is verifiable from source code.

---

## 1. Design Decisions

### Cookie-Based Sessions (No JWT)

**Decision**: Use HTTP-only cookie sessions with server-side token storage, not JWT.

**Rationale** (inferred from implementation):
- Session revocation is immediate (delete from DB) — no JWT expiry lag
- No token refresh complexity
- Session tokens never reach JavaScript (HttpOnly)
- Trade-off: Every request hits the database for session validation (mitigated by the 5-minute access tracking throttle)

**Source**: [`core/security.py`](../apps/api/app/core/security.py), [`api/deps.py`](../apps/api/app/api/deps.py)

### Argon2id for Password Hashing

**Decision**: Use `argon2-cffi` (Argon2id) instead of bcrypt.

**Rationale**: Argon2id is the current OWASP recommendation and is resistant to both GPU and side-channel attacks.

**Source**: [`core/security.py`](../apps/api/app/core/security.py) — `argon2.PasswordHasher()`

### Presigned URL Upload Pattern

**Decision**: Media uploads use a three-step presigned URL flow (request → client upload → confirm) instead of proxying through the API.

**Rationale**:
- Avoids buffering large files in API memory
- Works identically for both local and S3 storage backends
- Client gets direct upload to storage, reducing API latency

**Trade-off**: More complex client-side upload logic. Upload state machine (PENDING → UPLOADED → CONFIRMED) adds recovery complexity.

**Source**: `StorageService` in `storage/base.py`, `upload_media` in `api/v1/journal.py`

### Optimistic Locking on Journal Entries

**Decision**: Use a `version` column with `mapper_version_id_col` for concurrent edit detection.

**Rationale**: Prevents silent data loss when two clients edit the same entry simultaneously. The client must send the current version; mismatches yield `409 CONFLICT`.

**Trade-off**: Every update requires the client to track and send the version number.

**Source**: `JournalEntry` model in `db/models/journal.py`

### Separate ARQ Workers per Domain

**Decision**: Three independent worker processes (Media, Embedding, AI) on separate queues.

**Rationale**:
- Independent scaling: media-heavy workloads don't block AI generation
- Failure isolation: a stuck media job doesn't affect embeddings
- Queue visibility: each queue can be monitored independently

**Trade-off**: Three processes to manage and deploy. Shared lifecycle hooks lead to some code duplication.

**Source**: `MediaWorkerSettings`, `EmbeddingWorkerSettings`, `AIWorkerSettings` in `workers/arq_settings.py`

### Provider Abstraction for AI Services

**Decision**: Abstract both LLM and embedding services behind provider interfaces with factory functions.

**Rationale**:
- Easy provider switching via environment variable
- Mock providers for testing without external API calls
- Supports multiple backends (OpenAI, Gemini, Ollama, Grok) without business logic changes

**Source**: `LLMProvider` in `services/llm/__init__.py`, `EmbeddingProvider` in `services/embeddings/__init__.py`

### `CITEXT` for Email Storage

**Decision**: Use PostgreSQL `citext` extension for email columns instead of `LOWER()` indexes.

**Rationale**: Case-insensitive comparisons are automatic — no need for `WHERE LOWER(email) = ?` queries or functional indexes.

**Source**: `init.sql` schema in `infra/postgres/`, `User` model in `db/models/user.py`

---

## 2. Trade-offs

| Decision | Benefit | Cost |
|----------|---------|------|
| Cookie sessions | Immediate revocation, no client-side token management | DB hit per request |
| Three worker processes | Independent scaling, failure isolation | Operational complexity |
| Presigned URL uploads | No API buffering, backend-agnostic | Complex client flow |
| pgvector IVFFlat (lists=100) | Fast ANN search | Requires periodic `REINDEX` after bulk inserts; recall vs. speed trade-off |
| Soft delete on entries | Data recovery possible | Queries must filter `deleted_at IS NULL` |
| Keyset pagination (cursors) | Efficient for large datasets, no offset drift | Cannot jump to arbitrary page |
| Mock providers as default | Zero-config local dev | Must switch to real providers for actual AI features |
| `expire_on_commit=False` | Avoids lazy-load issues in async code | Stale data possible within a session |
| Monorepo | Shared CI, atomic commits across frontend/backend | Larger repo, cross-language tooling complexity |

---

## 3. Limitations

### Not Implemented (Marked in Code)

| Feature | Evidence |
|---------|----------|
| Video duration extraction | `process_media` in `workers/media.py` |
| Redis readiness check | `health.ready` in `api/v1/health.py` |
| Storage readiness check | `health.ready` in `api/v1/health.py` |
| Email verification flow | `users.is_verified` column, no endpoint |
| Push notifications | `devices.push_token` column, no service |
| OAuth login flow | `oauth_accounts` table, no callbacks |
| Mobile app support | `apps/mobile/` placeholder |

### Architectural Limitations

| Limitation | Detail |
|-----------|--------|
| No rate limiting | No request rate limiting middleware is configured |
| No response caching | No HTTP cache headers or Redis caching layer |
| Single-region | No multi-region or read-replica configuration evident |
| No Dockerfile | No production container image defined |
| No Kubernetes/Terraform | No cloud deployment manifests |
| Session stored in DB only | No Redis session cache; every auth check hits PostgreSQL |
| No WebSocket support | Recall and Reflect use SSE (unidirectional); no bidirectional streaming |
| ARQ pool per-request | `get_arq_pool` in `api/deps.py` creates new `ArqRedis` connection per request |

---

## 4. Known Issues & Edge Cases

### Media Worker — Hard Crash Recovery

If a media worker is killed by SIGKILL/OOM mid-processing, the database record stays at `processing_status=PROCESSING`. The `clean_stale_media` cron job only marks it as `FAILED` after 1 hour AND only if the ARQ job is `not_found` in Redis.

**Impact**: Up to 1-hour window where media appears "processing" but no worker is active.

**Source**: `process_media` in `workers/media.py`

### Embedding Version Mismatch

Embedding jobs include the entry `version` to prevent stale processing. If a user rapidly edits an entry, multiple embedding jobs may be enqueued. Only the latest version's embeddings should be kept.

**Source**: `EmbeddingWorker` in `workers/embedding.py`

### Job Enqueueing Failures Are Silent

If Redis is temporarily unavailable, job enqueueing failures are suppressed (`contextlib.suppress(Exception)`). The entry is saved, but no embedding/media/summary job is created.

**Impact**: Entries may lack embeddings until the next content update triggers a new job.

**Source**: Journal route handlers

### IVFFlat Index Requires Maintenance

The pgvector IVFFlat index (`lists=100`) becomes less accurate as the data distribution shifts significantly from the initial build. Periodic `REINDEX` is needed after bulk operations.

**Source**: `idx_embeddings_vector` in `db/models/ai.py`

### FastAPI Docs Disabled in Production

Interactive API documentation (`/docs`, `/redoc`, `/openapi.json`) is completely disabled when `APP_ENV=production`.

**Source**: `create_app` in `main.py`

### Yearly Summaries — Current Year Not Generated

The yearly summary endpoint returns `404` for the current year. Yearly summaries are only generated by the AI Worker cron job on January 1st (for the previous year). There is no on-demand generation for the current year.

**Source**: AI summary route logic
