# Database Schema

> Source of truth: [`apps/api/app/db/models/`](../apps/api/app/db/models/), [`apps/api/app/db/base.py`](../apps/api/app/db/base.py), [`infra/postgres/init.sql`](../infra/postgres/init.sql)

---

## 1. PostgreSQL Extensions

Enabled in [`infra/postgres/init.sql`](../infra/postgres/init.sql) at database creation:

| Extension | Purpose |
|-----------|---------|
| `pgcrypto` | `gen_random_uuid()` for server-side UUID generation |
| `pg_trgm` | Trigram-based fuzzy text search on entry titles |
| `vector` | pgvector — 768-dimensional vector embeddings + IVFFlat index |
| `citext` | Case-insensitive text columns for email |

---

## 2. Shared Mixins

Defined in [`db/base.py`](../apps/api/app/db/base.py). All models inherit from `Base` (SQLAlchemy `DeclarativeBase`).

| Mixin | Columns Added | Notes |
|-------|---------------|-------|
| `UUIDMixin` | `id UUID PK DEFAULT gen_random_uuid()` | Server-generated UUIDs |
| `TimestampMixin` | `created_at TIMESTAMPTZ`, `updated_at TIMESTAMPTZ` | Both server-managed via `func.now()` / `onupdate` |
| `SoftDeleteMixin` | `deleted_at TIMESTAMPTZ NULL` | Used for user-generated content |

---

## 3. Entity-Relationship Diagram

```mermaid
erDiagram
    users ||--o| user_settings : "has one"
    users ||--o{ oauth_accounts : "has many"
    users ||--o{ devices : "has many"
    users ||--o{ days : "has many"
    users ||--o{ tags : "has many"
    users ||--o{ collections : "has many"
    users ||--o{ media : "owns"
    users ||--o{ summaries : "has many"
    users ||--o{ embeddings : "has many"

    devices ||--o{ sessions : "has many"

    days ||--o{ journal_entries : "has many"
    days ||--o{ summaries : "has many"

    journal_entries ||--o{ journal_tags : "many-to-many"
    journal_entries ||--o{ collection_entries : "many-to-many"
    journal_entries ||--o{ entry_moods : "has many"
    journal_entries ||--o{ journal_media : "many-to-many"
    journal_entries ||--o{ journal_chunks : "has many"
    journal_entries ||--o{ summaries : "has many"

    tags ||--o{ journal_tags : "many-to-many"
    collections ||--o{ collection_entries : "many-to-many"
    moods ||--o{ entry_moods : "referenced by"
    media ||--o{ journal_media : "many-to-many"

    journal_chunks ||--o{ embeddings : "has many"

    users ||--o| recall_sessions : "has one"
    recall_sessions ||--o{ recall_messages : "has many"

    users ||--o| reflect_sessions : "has one"
    reflect_sessions ||--o{ reflect_messages : "has many"
    reflect_sessions ||--o{ reflect_entries : "has many"
    reflect_entries ||--|| journal_entries : "references"
```

---

## 4. Table Definitions

### 4.1 `users`

> Source: [`db/models/user.py`](../apps/api/app/db/models/user.py)

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK, server default | `gen_random_uuid()` |
| `email` | CITEXT | UNIQUE, NOT NULL | Case-insensitive |
| `display_name` | TEXT | NOT NULL | — |
| `password_hash` | TEXT | NULLABLE | NULL for OAuth-only accounts |
| `avatar_media_id` | UUID | FK → `media.id` ON DELETE SET NULL | — |
| `is_verified` | BOOLEAN | NOT NULL, default `false` | — |
| `created_at` | TIMESTAMPTZ | NOT NULL | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL | — |
| `deleted_at` | TIMESTAMPTZ | NULLABLE | Soft delete |

### 4.2 `user_settings`

> Source: [`db/models/user.py`](../apps/api/app/db/models/user.py)

| Column | Type | Constraints | Default |
|--------|------|-------------|---------|
| `user_id` | UUID | PK, FK → `users.id` CASCADE | — |
| `locale` | TEXT | NOT NULL | `en-US` |
| `timezone` | TEXT | NOT NULL | `UTC` |
| `theme` | TEXT | NOT NULL | `system` |
| `week_starts_on` | SMALLINT | NOT NULL, CHECK 0–6 | `1` |
| `default_reminder_time` | TIME | NULLABLE | — |
| `ai_enabled` | BOOLEAN | NOT NULL | `true` |
| `editor_font` | TEXT | NOT NULL | `inter` |
| `content_language` | TEXT | NOT NULL | `en` |
| `ai_persona_name` | TEXT | NOT NULL, CHECK IN ('Mira','Sage','Echo','Jour','Nova','Cache') | `Mira` |
| `created_at` | TIMESTAMPTZ | NOT NULL | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL | — |

### 4.3 `oauth_accounts`

> Source: [`db/models/auth.py`](../apps/api/app/db/models/auth.py)

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `provider` | ENUM(`google`, `apple`, `github`) | NOT NULL |
| `provider_user_id` | TEXT | NOT NULL |
| `email` | CITEXT | NULLABLE |
| `access_token_hint` | TEXT | NULLABLE |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`provider`, `provider_user_id`)
**Indexes**: `idx_oauth_user_id`

### 4.4 `devices`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `installation_id` | TEXT | NOT NULL |
| `name` | TEXT | NULLABLE |
| `platform` | ENUM(`web`, `ios`, `android`) | NOT NULL |
| `push_token` | TEXT | NULLABLE |
| `last_seen_at` | TIMESTAMPTZ | NOT NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`user_id`, `installation_id`)

### 4.5 `sessions`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `device_id` | UUID | FK → `devices.id` CASCADE |
| `token_hash` | TEXT | UNIQUE, NOT NULL |
| `created_ip` | INET | NULLABLE |
| `created_user_agent` | TEXT | NULLABLE |
| `expires_at` | TIMESTAMPTZ | NOT NULL |
| `revoked_at` | TIMESTAMPTZ | NULLABLE |
| `last_used_at` | TIMESTAMPTZ | NOT NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Indexes**: `idx_sessions_device_id`, `idx_sessions_expires_at`

### 4.6 `days`

> Source: [`db/models/journal.py`](../apps/api/app/db/models/journal.py)

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `date` | DATE | NOT NULL |
| `weather` | JSONB | NULLABLE |
| `location` | JSONB | NULLABLE |
| `created_at` | TIMESTAMPTZ | NOT NULL |
| `updated_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`user_id`, `date`)
**Indexes**: `idx_days_user_date` (user_id, date DESC)

### 4.7 `journal_entries`

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK | — |
| `day_id` | UUID | FK → `days.id` CASCADE | — |
| `title` | TEXT | NULLABLE | — |
| `content` | JSONB | NOT NULL, default `'{}'` | Tiptap JSON |
| `content_text` | TEXT | NULLABLE | Plain text extraction |
| `content_hash` | TEXT | NULLABLE | SHA-256 for staleness detection |
| `word_count` | INTEGER | NOT NULL, default 0 | — |
| `search_vector` | TSVECTOR | NULLABLE | Full-text search |
| `is_favorite` | BOOLEAN | NOT NULL, default `false` | — |
| `embedding_status` | ENUM | NULLABLE, default `pending` | `pending`/`processing`/`completed`/`failed` |
| `version` | INTEGER | NOT NULL, default 1 | Optimistic locking |
| `created_at` | TIMESTAMPTZ | NOT NULL | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL | — |
| `deleted_at` | TIMESTAMPTZ | NULLABLE | Soft delete |

**Indexes**:
- `idx_entries_day_id`
- `idx_entries_active` — partial: `deleted_at IS NULL`, ordered by `created_at DESC`
- `idx_entries_favorite` — partial: `is_favorite = TRUE AND deleted_at IS NULL`
- `idx_entries_search` — GIN on `search_vector`
- `idx_entries_title_trgm` — GIN trigram on `title` (partial, `deleted_at IS NULL`)

### 4.8 `tags`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `name` | TEXT | NOT NULL, CHECK `name = lower(name)` |
| `color` | TEXT | NOT NULL, default `#7C6EE6` |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`user_id`, `name`)

### 4.9 `journal_tags` (Junction)

| Column | Type | Constraints |
|--------|------|-------------|
| `journal_entry_id` | UUID | PK, FK → `journal_entries.id` CASCADE |
| `tag_id` | UUID | PK, FK → `tags.id` CASCADE |

**Indexes**: `idx_journal_tags_entry` (journal_entry_id), `idx_journal_tags_tag` (tag_id)

### 4.10 `moods`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `name` | TEXT | UNIQUE, NOT NULL |
| `color` | TEXT | NOT NULL |

System-defined (not per-user).

### 4.11 `entry_moods`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `journal_entry_id` | UUID | FK → `journal_entries.id` CASCADE |
| `mood_id` | UUID | FK → `moods.id` CASCADE |
| `intensity` | SMALLINT | NOT NULL, CHECK 1–10, default 5 |

**Unique**: (`journal_entry_id`, `mood_id`)
**Indexes**: `idx_entry_moods_entry` (journal_entry_id)

### 4.12 `collections`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `name` | TEXT | NOT NULL, CHECK `name = lower(name)` |
| `description` | TEXT | NULLABLE |
| `icon` | TEXT | NULLABLE |
| `is_pinned` | BOOLEAN | NOT NULL, default `false` |
| `created_at` | TIMESTAMPTZ | NOT NULL |
| `updated_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`user_id`, `name`)

### 4.13 `collection_entries` (Junction)

| Column | Type | Constraints |
|--------|------|-------------|
| `collection_id` | UUID | PK, FK → `collections.id` CASCADE |
| `journal_entry_id` | UUID | PK, FK → `journal_entries.id` CASCADE |
| `position` | INTEGER | NOT NULL, default 0 |
| `added_at` | TIMESTAMPTZ | NOT NULL |

**Indexes**: `idx_collection_entries_entry` (journal_entry_id)

### 4.14 `media`

> Source: [`db/models/media.py`](../apps/api/app/db/models/media.py)

| Column | Type | Constraints | Notes |
|--------|------|-------------|-------|
| `id` | UUID | PK | — |
| `user_id` | UUID | FK → `users.id` CASCADE | — |
| `storage_key` | TEXT | UNIQUE, NOT NULL | Object path in storage |
| `thumbnail_key` | TEXT | NULLABLE | `thumbnails/{storage_key}` |
| `media_type` | ENUM(`image`, `video`) | NOT NULL | — |
| `mime_type` | TEXT | NOT NULL | Client-declared |
| `size` | BIGINT | NOT NULL | Bytes |
| `width` | INTEGER | NULLABLE | Extracted by worker |
| `height` | INTEGER | NULLABLE | Extracted by worker |
| `duration_seconds` | INTEGER | NULLABLE | Reserved for video |
| `color_palette` | TEXT[] | NULLABLE | — |
| `blurhash` | TEXT | NULLABLE | Computed by worker |
| `caption` | TEXT | NULLABLE | — |
| `alt_text` | TEXT | NULLABLE | — |
| `upload_status` | ENUM | NOT NULL | `pending` → `uploaded` → `expired` |
| `upload_expires_at` | TIMESTAMPTZ | NOT NULL | — |
| `processing_status` | ENUM | NULLABLE | `pending` → `processing` → `completed`/`failed` |
| `processing_error` | TEXT | NULLABLE | — |
| `processed_at` | TIMESTAMPTZ | NULLABLE | — |
| `metadata` | JSONB | NOT NULL, default `'{}'` | — |
| `created_at` | TIMESTAMPTZ | NOT NULL | — |
| `updated_at` | TIMESTAMPTZ | NOT NULL | — |

**Indexes**:
- `idx_media_user_id`
- `idx_media_stale_upload` — partial: `upload_status = 'pending'`
- `idx_media_pending_processing` — partial: `processing_status IN ('pending', 'processing')`

### 4.15 `journal_media` (Junction)

| Column | Type | Constraints |
|--------|------|-------------|
| `journal_entry_id` | UUID | PK, FK → `journal_entries.id` CASCADE |
| `media_id` | UUID | PK, FK → `media.id` CASCADE |
| `position` | INTEGER | NOT NULL, default 0 |

**Indexes**: `idx_journal_media_entry` (journal_entry_id)

### 4.16 `journal_chunks`

> Source: [`db/models/ai.py`](../apps/api/app/db/models/ai.py)

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `journal_entry_id` | UUID | FK → `journal_entries.id` CASCADE |
| `chunk_index` | INTEGER | NOT NULL |
| `content` | TEXT | NOT NULL |
| `content_hash` | TEXT | NOT NULL |
| `token_count` | INTEGER | NOT NULL |
| `character_count` | INTEGER | NOT NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`journal_entry_id`, `chunk_index`)
**Indexes**:
- `idx_chunks_entry_id` (journal_entry_id)
- `idx_chunks_hash` (journal_entry_id, content_hash)

### 4.17 `embeddings`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `chunk_id` | UUID | FK → `journal_chunks.id` CASCADE |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `provider` | TEXT | NOT NULL |
| `model` | TEXT | NOT NULL |
| `embedding` | vector(768) | NOT NULL |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**Unique**: (`chunk_id`, `model`)
**Indexes**:
- `idx_embeddings_vector` — IVFFlat with `vector_cosine_ops` (lists=100)
- `idx_embeddings_user_id`, `idx_embeddings_chunk_id`

### 4.18 `summaries`

| Column | Type | Constraints |
|--------|------|-------------|
| `id` | UUID | PK |
| `user_id` | UUID | FK → `users.id` CASCADE |
| `scope` | ENUM(`entry`,`day`,`week`,`month`,`year`) | NOT NULL |
| `kind` | ENUM(`summary`) | NOT NULL |
| `journal_entry_id` | UUID | FK NULLABLE |
| `day_id` | UUID | FK NULLABLE |
| `period_start` | DATE | NULLABLE |
| `period_end` | DATE | NULLABLE |
| `content` | TEXT | NOT NULL |
| `highlights` | JSONB | NULLABLE |
| `challenges` | JSONB | NULLABLE |
| `themes` | JSONB | NULLABLE |
| `mood_analysis` | JSONB | NULLABLE |
| `content_hash` | TEXT | NULLABLE |
| `provider` | TEXT | NOT NULL |
| `model` | TEXT | NOT NULL |
| `prompt_version` | TEXT | NOT NULL, default `v1` |
| `created_at` | TIMESTAMPTZ | NOT NULL |

**CHECK Constraint** (`valid_summary_reference`): Ensures mutually exclusive scope references:
- `entry` scope → requires `journal_entry_id`, forbids others
- `day` scope → requires `day_id`, forbids others
- `week`/`month`/`year` scope → requires `period_start` + `period_end`, forbids others

**Indexes**:
- `idx_summaries_user` (user_id, scope, kind, created_at DESC)
- `idx_summaries_entry` — partial on journal_entry_id IS NOT NULL (journal_entry_id, kind, created_at DESC)
- `idx_summaries_day` — partial on day_id IS NOT NULL (day_id, kind, created_at DESC)
- `idx_summaries_period` — partial on period_start IS NOT NULL (user_id, scope, period_start, created_at DESC)

### 4.19 `recall_sessions` / `recall_messages`

| Table | Key Columns |
|-------|-------------|
| `recall_sessions` | `id`, `user_id` (UNIQUE) |
| `recall_messages` | `id`, `session_id`, `role` (CHECK: user/assistant), `content`, `retrieved_entries` (JSONB), `created_at` |

One session per user (forever). Messages ordered by `created_at ASC`.

**Indexes**:
- `idx_recall_sessions_user` (user_id)
- `idx_recall_messages_session` (session_id, created_at)

### 4.20 `reflect_sessions` / `reflect_messages` / `reflect_entries`

| Table | Key Columns |
|-------|-------------|
| `reflect_sessions` | `id`, `user_id` (UNIQUE) |
| `reflect_messages` | `id`, `session_id`, `date`, `role` (CHECK: user/assistant), `content`, `created_at` |
| `reflect_entries` | `id`, `session_id`, `journal_entry_id` (FK), `date` (UNIQUE per session), `last_message_id` (FK) |

One session per user (forever). Messages scoped by `date`. `reflect_entries` tracks auto-generated journal entries from conversations.

**Indexes**:
- `idx_reflect_sessions_user` (user_id)
- `idx_reflect_messages_session_date` (session_id, date, created_at)
- `idx_reflect_messages_session_created` (session_id, created_at DESC)
- `idx_reflect_entries_session_date` (session_id, date)

---

## 5. Enums

> Source: [`db/enums.py`](../apps/api/app/db/enums.py)

| Enum | Values |
|------|--------|
| `OAuthProvider` | `google`, `apple`, `github` |
| `DevicePlatform` | `web`, `ios`, `android` |
| `MediaType` | `image`, `video` |
| `MediaUploadStatus` | `pending`, `uploaded`, `expired` |
| `MediaProcessingStatus` | `pending`, `processing`, `completed`, `failed` |
| `SummaryScope` | `entry`, `day`, `week`, `month`, `year` |
| `SummaryKind` | `summary` |
| `EmbeddingStatus` | `pending`, `processing`, `completed`, `failed` |

---

## 6. Connection Configuration

> Source: [`db/engine.py`](../apps/api/app/db/engine.py), [`db/session.py`](../apps/api/app/db/session.py)

| Parameter | Value |
|-----------|-------|
| Driver | `asyncpg` |
| Pool size | 5 |
| Max overflow | 10 |
| Pool pre-ping | `true` |
| Echo | `false` |
| expire_on_commit | `false` |
| autoflush | `false` |
| autocommit | `false` |

Session lifecycle: one session per request via `get_db()`. Commits on clean exit; rolls back on exception.

---

## 7. Migrations

Managed via **Alembic** with autogenerate:

```bash
make db.migrate       # Apply all pending migrations
make db.rollback      # Roll back last migration
make db.revision MSG="description"  # Create new migration
make db.reset         # Drop + recreate + migrate
make db.seed COUNT=N  # Seed with sample data
```
