# Deployment & Infrastructure

> Source of truth: [`infra/`](../infra/), [`.github/workflows/`](../.github/workflows/), [`Makefile`](../Makefile)

---

## 1. Infrastructure Components

```mermaid
graph TB
    subgraph "Docker Compose (infra/docker-compose.yml)"
        PG["PostgreSQL 16<br/>pgvector/pgvector:pg16<br/>Port 5432"]
        REDIS["Redis 7<br/>redis:7-alpine<br/>Port 6379"]
        LS["LocalStack 3<br/>S3 service only<br/>Port 4566"]
    end

    subgraph "Application Processes"
        API["FastAPI Server<br/>uvicorn :8000"]
        WEB["Next.js Dev Server<br/>:3000"]
        MW["Media Worker"]
        EW["Embedding Worker"]
        AW["AI Worker"]
    end

    API --> PG
    API --> REDIS
    MW --> PG
    MW --> REDIS
    EW --> PG
    EW --> REDIS
    AW --> PG
    AW --> REDIS
    WEB -->|proxy /api/*| API
```

---

## 2. Docker Compose Services

> Source: [`infra/docker-compose.yml`](../infra/docker-compose.yml)

### PostgreSQL

```yaml
image: pgvector/pgvector:pg16
ports: "5432:5432"
volumes:
  - postgres_data:/var/lib/postgresql/data
  - ./postgres/init.sql:/docker-entrypoint-initdb.d/init.sql
```

The `init.sql` enables four extensions: `pgcrypto`, `pg_trgm`, `vector`, `citext`.

Environment defaults: `POSTGRES_USER=daycache`, `POSTGRES_PASSWORD=daycache`, `POSTGRES_DB=daycache`.

### Redis

```yaml
image: redis:7-alpine
ports: "6379:6379"
volumes:
  - redis_data:/data
  - ./redis/redis.conf:/usr/local/etc/redis/redis.conf
command: redis-server /usr/local/etc/redis/redis.conf
```

### LocalStack (S3)

```yaml
image: localstack/localstack:3
ports: "4566:4566"
environment:
  SERVICES: s3
  PERSISTENCE: 1
```

Only the S3 service is booted. A startup script at `./localstack/init-s3.sh` auto-creates the `daycache-media` bucket.

Health check: `curl -sf http://localhost:4566/_localstack/health`

---

## 3. CI/CD Pipelines

> Source: [`.github/workflows/`](../.github/workflows/)

### API Pipeline (`api.yml`)

Triggers on push/PR to `main` or `develop` when `apps/api/**` changes.

| Job | Steps |
|-----|-------|
| **Lint** | `ruff check`, `ruff format --check` |
| **Type Check** | `pyright` (strict mode) |
| **Test** | Spin up PostgreSQL (pgvector) + Redis services, run `alembic upgrade head`, then `pytest` |

CI services mirror production:
- `pgvector/pgvector:pg16` with health checks
- `redis:7-alpine` with health checks

### Web Pipeline (`web.yml`)

Triggers on push/PR to `main` or `develop` when `apps/web/**` changes.

| Job | Dependencies | Steps |
|-----|-------------|-------|
| **Lint** | — | `eslint`, `prettier --check` |
| **Type Check** | — | `tsc --noEmit` |
| **Build** | lint + type-check | `pnpm build` |

Uses `pnpm` with `--frozen-lockfile` and Node.js 22.

### Infra Pipeline (`infra.yml`)

Triggers on push/PR to `main` or `develop` when `infra/**` changes.

| Job | Steps |
|-----|-------|
| **Validate** | `docker compose -f infra/docker-compose.yml config --quiet` |

### Concurrency

All pipelines use concurrency groups (`workflow-ref`) with `cancel-in-progress: true` to avoid redundant runs.

---

## 4. Next.js API Proxy

> Source: [`apps/web/next.config.ts`](../apps/web/next.config.ts)

The Next.js dev server proxies all `/api/*` requests to the FastAPI backend:

```typescript
rewrites: [
  { source: "/api/:path*", destination: "http://127.0.0.1:8000/api/:path*" }
]
```

This allows the frontend to make same-origin API calls, avoiding CORS issues during development.

---

## 5. Client-Side Auth Guard

> Source: [`apps/web/proxy.ts`](../apps/web/proxy.ts)

The `proxy.ts` file contains an auth guard function that checks for the `daycache_session` cookie:
- **No cookie + non-auth page** → Redirect to `/login`
- **Has cookie + auth page** → Redirect to `/`

> **Note**: This file is **not** wired as Next.js middleware (no `middleware.ts` exists in the web app root). The guard logic must be imported and invoked explicitly, or a `middleware.ts` file must be created that re-exports the `proxy` function for the Next.js middleware convention to activate it.

---

## 6. Pre-Commit Hooks

> Source: [`.pre-commit-config.yaml`](../.pre-commit-config.yaml)

| Hook | Scope | Tool |
|------|-------|------|
| `trailing-whitespace` | All files | pre-commit-hooks |
| `end-of-file-fixer` | All files | pre-commit-hooks |
| `check-yaml`, `check-toml`, `check-json` | Config files | pre-commit-hooks |
| `check-merge-conflict` | All files | pre-commit-hooks |
| `check-added-large-files` (>500KB) | All files | pre-commit-hooks |
| `detect-private-key` | All files | pre-commit-hooks |
| `mixed-line-ending` (LF) | All files | pre-commit-hooks |
| `ruff` (lint + fix) | `apps/api/` | ruff-pre-commit |
| `ruff-format` | `apps/api/` | ruff-pre-commit |
| `prettier` | `apps/web/` | local (pnpm) |
| `eslint` | `apps/web/` | local (pnpm) |
| `tsc` | `apps/web/` | local (pnpm) |
| `pyright` | `apps/api/` | local (uv) |

---

## 7. Production Deployment

> **Note**: Production deployment configuration (Dockerfiles, Kubernetes manifests, Terraform) is **not evident from the codebase**. The current setup is designed for local development with Docker Compose.

### What the code tells us about production expectations

| Signal | Evidence |
|--------|----------|
| `APP_ENV=production` disables interactive docs | [`main.py`](../apps/api/app/main.py) — `create_app()` |
| JSON structured logging in non-dev environments | [`core/logging.py`](../apps/api/app/core/logging.py) |
| `SESSION_COOKIE_SECURE=true` in production | [`api/v1/auth.py`](../apps/api/app/api/v1/auth.py) — `login()` cookie logic |
| S3/R2 storage backend for production | `STORAGE_BACKEND=s3` with real credentials |
| Pool configuration (5+10 connections) | [`db/engine.py`](../apps/api/app/db/engine.py) — `create_engine()` |
| Health + readiness endpoints for probes | [`api/v1/health.py`](../apps/api/app/api/v1/health.py) |
| `X-Forwarded-For` client IP extraction | [`middleware/logging.py`](../apps/api/app/middleware/logging.py) — `RequestLoggingMiddleware` |

### Inferred Production Architecture

```mermaid
graph TB
    LB[Load Balancer<br/>TLS termination]
    LB --> API1[API Instance 1]
    LB --> API2[API Instance N]
    API1 --> PG[(PostgreSQL 16<br/>pgvector)]
    API2 --> PG
    API1 --> REDIS[(Redis 7)]
    API2 --> REDIS
    MW1[Media Worker 1..N] --> PG
    MW1 --> REDIS
    EW1[Embedding Worker 1..N] --> PG
    EW1 --> REDIS
    AW1[AI Worker 1..N] --> PG
    AW1 --> REDIS
    MW1 --> S3[(S3 / R2)]
    API1 --> S3
```
