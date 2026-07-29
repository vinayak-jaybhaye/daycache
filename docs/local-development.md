# Local Development

> Source of truth: [`Makefile`](../Makefile), [`apps/api/pyproject.toml`](../apps/api/pyproject.toml), [`apps/web/package.json`](../apps/web/package.json)

---

## 1. Prerequisites

| Tool | Version | Purpose |
|------|---------|---------|
| **Python** | ≥ 3.12 | Backend runtime |
| **uv** | Latest | Python package manager + virtual env |
| **Node.js** | 22 | Frontend runtime |
| **pnpm** | Latest | Node package manager |
| **Docker** + **Docker Compose** | Latest | PostgreSQL, Redis, LocalStack |
| **pre-commit** | Latest | Git hooks |

---

## 2. Quick Start

```bash
# 1. Clone the repository
git clone <repo-url> && cd daycache

# 2. Copy environment config
cp .env.example .env

# 3. Install all dependencies and git hooks
make setup

# 4. Start local infrastructure (Postgres + Redis + LocalStack)
make dev.infra

# 5. Run database migrations
make db.migrate

# 6. Start the API and web servers (each in a separate terminal)
make dev.api    # FastAPI at http://localhost:8000
make dev.web    # Next.js at http://localhost:3000

# 7. (Optional) Start background workers
make dev.workers
```

Or start everything at once:
```bash
make dev.all    # API + web + all 3 workers in parallel
```

---

## 3. Available Make Targets

### Setup & Environment

| Command | Description |
|---------|-------------|
| `make setup` | Install pnpm deps, uv deps, and pre-commit hooks |
| `make reset` | Stop all services, wipe Docker volumes, restart fresh |
| `make help` | Show all available targets |

### Development Servers

| Command | Description |
|---------|-------------|
| `make dev.api` | FastAPI with hot-reload at `:8000` |
| `make dev.web` | Next.js dev server at `:3000` |
| `make dev.workers` | All 3 ARQ workers in parallel |
| `make dev.all` | API + web + all workers in parallel |
| `make dev.infra` | Docker Compose up (Postgres + Redis + LocalStack) |

### Individual Workers

| Command | Description |
|---------|-------------|
| `make dev.worker.media` | Media processing worker |
| `make dev.worker.embedding` | Embedding generation worker |
| `make dev.worker.ai` | AI summaries + Reflect evaluation worker |

### Code Quality

| Command | Description |
|---------|-------------|
| `make lint` | Lint Python (ruff) and TypeScript (ESLint) |
| `make format` | Auto-format Python (ruff) and TypeScript (Prettier) |
| `make format.check` | Check formatting without changes (CI mode) |
| `make type-check` | Run Pyright (Python) and tsc (TypeScript) |
| `make check` | Full CI check: lint + format check + type-check + test |

### Database

| Command | Description |
|---------|-------------|
| `make db.migrate` | Apply all pending Alembic migrations |
| `make db.rollback` | Roll back the last migration |
| `make db.revision MSG="..."` | Create a new auto-generated migration |
| `make db.reset` | Drop + recreate database + run migrations |
| `make db.seed COUNT=N` | Seed database with N sample records |

### Infrastructure

| Command | Description |
|---------|-------------|
| `make infra.up` | Start all Docker Compose services |
| `make infra.down` | Stop all Docker Compose services |
| `make infra.logs` | Tail infrastructure logs |

---

## 4. Test Suite

```bash
# Run all tests
make test

# Run API tests with verbose output
make test.api

# Run API tests in watch mode
make test.watch
```

### Test Configuration

- **Framework**: pytest with `pytest-asyncio` (auto mode)
- **HTTP Client**: `httpx.AsyncClient` with `ASGITransport`
- **Database**: Uses `daycache_test` database (separate from dev)
- **Isolation**: Each test runs in a rolled-back transaction
- **AI providers**: Forced to `mock` mode in tests
- **Test database URL**: `postgresql+asyncpg://daycache:daycache@localhost:5432/daycache_test`

### Test Files

| File | Coverage Area |
|------|---------------|
| `test_auth.py` | Registration, login, logout, sessions, devices |
| `test_journal.py` | CRUD entries, days, tags, moods on entries |
| `test_collections.py` | Collection CRUD, entry association |
| `test_tags.py` | Tag CRUD |
| `test_search.py` | Instant, semantic, hybrid search |
| `test_media.py` | Upload flow, confirm, delete |
| `test_media_storage.py` | Storage backend integration |
| `test_media_worker.py` | Media processing worker |
| `test_journal_media.py` | Entry ↔ media association |
| `test_embedding_pipeline.py` | Chunking + embedding generation |
| `test_ai_summary.py` | Summary generation and caching |
| `test_recall.py` | Recall Q&A pipeline |
| `test_reflect.py` | Reflect conversational flow |
| `test_personas.py` | Persona listing and selection |
| `test_health.py` | Health and readiness probes |

---

## 5. API Documentation (Interactive)

When `APP_ENV=development` (default), interactive docs are available:

| URL | Tool |
|-----|------|
| `http://localhost:8000/docs` | Swagger UI |
| `http://localhost:8000/redoc` | ReDoc |
| `http://localhost:8000/openapi.json` | OpenAPI JSON spec (auto-generated) |

> **Note**: These URLs serve live-generated documentation from FastAPI's built-in OpenAPI integration. They are disabled in `production` mode.

### Local Storage Routes

When `STORAGE_BACKEND=local` (the default for local development), additional internal routes are mounted at `/internal/`:

| Method | Endpoint | Description |
|--------|----------|-------------|
| `PUT` | `/internal/upload/{path}` | Emulates S3 presigned PUT upload |
| `GET` | `/internal/files/{path}` | Emulates S3 presigned GET download |

These routes are **not** mounted in production. They exist to allow the presigned URL upload/download flow to work locally without requiring LocalStack or AWS S3.

---

## 6. Troubleshooting

### Database connection errors

```
sqlalchemy.exc.OperationalError: connection refused
```

**Fix**: Ensure Docker services are running:
```bash
make dev.infra
docker compose -f infra/docker-compose.yml ps
```

### Migration errors

```
alembic.util.exc.CommandError: Target database is not up to date
```

**Fix**: Apply pending migrations:
```bash
make db.migrate
```

For a clean slate:
```bash
make db.reset
```

### Port conflicts

```
Error: address already in use :8000
```

**Fix**: Kill the process using the port:
```bash
lsof -ti:8000 | xargs kill -9
```

### Missing environment variables

```
pydantic_core._pydantic_core.ValidationError: SECRET_KEY field required
```

**Fix**: Ensure `.env` exists and has all required variables:
```bash
cp .env.example .env
```

### pgvector extension missing

```
ERROR: type "vector" does not exist
```

**Fix**: The `pgvector/pgvector:pg16` Docker image includes the extension. Ensure you're using the correct image and that `init.sql` has run:
```bash
make reset
```

### Worker not processing jobs

**Fix**: Ensure Redis is running and workers are started:
```bash
make dev.infra
make dev.workers
```

Check worker logs for connection errors.
