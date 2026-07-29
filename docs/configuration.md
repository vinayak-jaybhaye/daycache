# Configuration & Environment Variables

> Source of truth: [`apps/api/app/core/config.py`](../apps/api/app/core/config.py), [`.env.example`](../.env.example)

All settings are managed via **pydantic-settings** (`BaseSettings`). Values are read from environment variables or the root `.env` file. The settings singleton is accessed via `get_settings()` (cached with `@lru_cache`).

---

## 1. Environment File

Copy `.env.example` to `.env` at the repository root:

```bash
cp .env.example .env
```

The `.env` file is loaded from the workspace root (`daycache/.env`), resolved via `Path(__file__).resolve().parents[4]` in `config.py`.

> **Never commit `.env` to version control.** It is listed in `.gitignore`.

---

## 2. Required Variables

These have **no default** and will cause a startup failure if missing:

| Variable | Type | Description |
|----------|------|-------------|
| `SECRET_KEY` | SecretStr | Session token signing key. **Must be ≥ 32 characters.** Aliases: `API_SECRET_KEY` |
| `DATABASE_URL` | PostgresDsn | Full async SQLAlchemy DSN (e.g., `postgresql+asyncpg://user:pass@host:5432/db`) |
| `REDIS_URL` | RedisDsn | Redis connection URL (e.g., `redis://localhost:6379/0`) |

---

## 3. All Variables Reference

### Application

| Variable | Type | Default | Aliases | Description |
|----------|------|---------|---------|-------------|
| `APP_NAME` | str | `DayCache API` | — | Application name in logs and OpenAPI docs |
| `APP_VERSION` | str | `0.1.0` | — | Semantic version |
| `APP_ENV` | `development` \| `staging` \| `production` | `development` | `API_ENV` | Controls logging format, docs visibility, cookie security |

### Security

| Variable | Type | Default | Aliases | Description |
|----------|------|---------|---------|-------------|
| `SECRET_KEY` | SecretStr | **required** | `API_SECRET_KEY` | Min 32 chars. Used for session token hashing |

### Session / Cookie

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `SESSION_TTL` | int | `2592000` (30 days) | Session lifetime in seconds |
| `SESSION_COOKIE_NAME` | str | `daycache_session` | Cookie key name |
| `SESSION_COOKIE_SECURE` | bool | `true` | Secure flag setting (see note below) |
| `SESSION_COOKIE_DOMAIN` | str \| null | `null` | Cookie domain |
| `SESSION_COOKIE_SAMESITE` | `lax` \| `strict` \| `none` | `lax` | SameSite attribute |
| `SESSION_COOKIE_PATH` | str | `/` | Cookie path |

> **Cookie `Secure` flag**: The _effective_ `Secure` attribute on the cookie is computed as `SESSION_COOKIE_SECURE AND APP_ENV == "production"`. This means the cookie is only marked `Secure` in production, even though the setting defaults to `true`. In `development` and `test` environments, the `Secure` flag is always `false` to allow HTTP-only local development.

### Database

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `DATABASE_URL` | PostgresDsn | **required** | `postgresql+asyncpg://user:pass@host:port/db` |

### Redis

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `REDIS_URL` | RedisDsn | **required** | `redis://host:port/db` |

### CORS

| Variable | Type | Default | Aliases | Description |
|----------|------|---------|---------|-------------|
| `CORS_ORIGINS` | str (comma-separated) or list | `[]` | `API_CORS_ORIGINS` | Allowed origins for cross-origin requests |

### Logging

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `LOG_LEVEL` | str | `INFO` | Python logging level (DEBUG, INFO, WARNING, etc.) |

### Storage

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `STORAGE_BACKEND` | `local` \| `s3` | `local` | Object storage backend |
| `STORAGE_LOCAL_ROOT` | str | `/tmp/daycache` | Local filesystem root (only when backend=local) |

### S3 / R2 (only when `STORAGE_BACKEND=s3`)

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `S3_BUCKET` | str | `""` | S3 bucket name |
| `S3_REGION` | str | `""` | AWS region |
| `S3_ACCESS_KEY_ID` | str | `""` | AWS access key |
| `S3_SECRET_ACCESS_KEY` | SecretStr | `""` | AWS secret key |
| `S3_ENDPOINT_URL` | str | `""` | Custom endpoint (for R2, MinIO, LocalStack) |

### Media Uploads

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `MEDIA_MAX_SIZE` | int | `52428800` (50 MB) | Max upload size in bytes |
| `MEDIA_UPLOAD_TTL` | int | `300` | Presigned PUT URL lifetime (seconds) |
| `MEDIA_READ_URL_TTL` | int | `3600` | Signed read URL lifetime (seconds) |

### AI Embeddings

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `AI_EMBEDDING_PROVIDER` | `mock` \| `openai` \| `gemini` \| `ollama` | `mock` | Embedding provider |
| `AI_EMBEDDING_MODEL` | str | `text-embedding-3-small` | Model name passed to provider |
| `OPENAI_API_KEY` | SecretStr | `""` | OpenAI API key (for embedding provider) |
| `GEMINI_API_KEY` | SecretStr | `""` | Gemini API key (for embedding provider) |
| `OLLAMA_BASE_URL` | str | `http://localhost:11434` | Ollama service URL |

### AI LLM

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `AI_LLM_PROVIDER` | `mock` \| `openai` \| `gemini` \| `ollama` \| `grok` \| `xai` | `mock` | LLM provider |
| `AI_LLM_MODEL` | str | `gemini-2.0-flash` | Default LLM model |
| `AI_LLM_API_KEY` | SecretStr | `""` | API key for OpenAI/Gemini/Grok |

### Reflect-Specific Models

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `AI_REFLECT_STREAM_MODEL` | str | `claude-sonnet-4-6` | Streaming chat model (low latency) |
| `AI_REFLECT_EVAL_MODEL` | str | `claude-haiku-4-5` | Evaluation model (cheap/fast YES/NO) |
| `AI_REFLECT_GEN_MODEL` | str | `claude-sonnet-4-6` | Entry generation model (high prose quality) |

### Recall

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `RECALL_RELEVANCE_THRESHOLD` | float | `0.5` | Minimum vector similarity score |
| `RECALL_RATE_LIMIT` | int | `20` | Max queries per time window |

### Frontend (Next.js)

| Variable | Type | Description |
|----------|------|-------------|
| `NEXT_PUBLIC_API_URL` | str | API base URL exposed to browser (default: `http://localhost:8000`) |

### Infrastructure (Docker Compose)

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `POSTGRES_USER` | str | `daycache` | PostgreSQL superuser |
| `POSTGRES_PASSWORD` | str | `daycache` | PostgreSQL password |
| `POSTGRES_DB` | str | `daycache` | Default database name |

---

## 4. Environment Modes

| `APP_ENV` | Docs Available | Logging Format | Cookie Secure | Notes |
|-----------|---------------|----------------|---------------|-------|
| `development` | Yes (`/docs`, `/redoc`, `/openapi.json`) | Human-readable | `false` | Default |
| `staging` | Yes | JSON structured | Per config | — |
| `production` | No (all disabled) | JSON structured | `true` | — |

---

## 5. Feature Flags

The following settings act as feature toggles:

| Setting | Effect when changed |
|---------|-------------------|
| `AI_EMBEDDING_PROVIDER=mock` | Generates dummy 768-float arrays locally — no external calls |
| `AI_LLM_PROVIDER=mock` | Returns mock LLM replies — no external calls |
| `user_settings.ai_enabled=false` | Disables AI features per-user |
| `STORAGE_BACKEND=local` | Writes files to local disk; mounts internal presigned-URL routes |
| `STORAGE_BACKEND=s3` | Uses S3-compatible storage with presigned URLs |

---

## 6. Generating a Secret Key

```bash
openssl rand -hex 32
```

This produces a 64-character hex string (32 bytes), satisfying the ≥ 32-character requirement.
