# DayCache

AI-powered journaling. A modern, privacy-first alternative to Day One.

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16, React 19, TypeScript, Tailwind CSS v4 |
| Backend | FastAPI, SQLAlchemy (async), Alembic, Pydantic v2 |
| Database | PostgreSQL 16 |
| Cache / Queue | Redis 7 |
| Python tooling | uv, ruff, pyright, pytest |
| JS tooling | pnpm, ESLint, Prettier, tsc |
| Infrastructure | Docker Compose |
| CI | GitHub Actions |

## Repository Structure

```
daycache/
├── apps/
│   ├── web/        Next.js frontend
│   ├── api/        FastAPI backend
│   └── mobile/     React Native (future placeholder)
├── docs/           Architecture docs, ADRs, guidelines
├── infra/          Docker Compose, Postgres, Redis configs
├── .github/        GitHub Actions CI workflows
├── Makefile        Developer command shortcuts
├── pyproject.toml  uv workspace root
└── pnpm-workspace.yaml  pnpm workspace root
```

## Quick Start

```bash
# 1. Install all dependencies and git hooks
make setup

# 2. Start local infrastructure (Postgres + Redis + LocalStack S3)
make dev.infra

# 3. Run database migrations
make db.migrate

# 4. Start everything (API + web + background workers)
make dev.all
```

Or start services individually:

```bash
make dev.api       # FastAPI at http://localhost:8000
make dev.web       # Next.js at http://localhost:3000
make dev.workers   # Media, Embedding, AI workers
```

## Common Commands

| Command | Description |
|---|---|
| `make setup` | Install deps + git hooks |
| `make dev.all` | Start API + web + all workers |
| `make dev.web` | Next.js dev server |
| `make dev.api` | FastAPI dev server |
| `make dev.workers` | Start all background workers |
| `make dev.infra` | Start Postgres + Redis + LocalStack |
| `make lint` | Lint all code |
| `make format` | Auto-format all code |
| `make type-check` | Run Pyright + tsc |
| `make test` | Run all tests |
| `make check` | Full CI check locally |
| `make db.migrate` | Apply migrations |
| `make db.rollback` | Roll back last migration |
| `make reset` | Wipe local env and restart |

Run `make help` for the complete list.

## Documentation

Full documentation is in [`docs/`](docs/README.md).

| Document | Description |
|----------|-------------|
| [Local Development](docs/local-development.md) | Setup, Make targets, test suite, troubleshooting |
| [Architecture](docs/architecture.md) | System layers, request flow, module structure |
| [API Reference](docs/api-reference.md) | All endpoints, request/response schemas, errors |
| [API Conventions](docs/api-conventions.md) | Error envelopes, pagination, naming rules |
| [Database Design](docs/database.md) | Schema, indexes, enums, ER diagram |
| [Configuration](docs/configuration.md) | Environment variables and defaults |
| [Workers](docs/workers.md) | ARQ background workers, queues, cron jobs |
| [AI & Search](docs/ai-and-search.md) | LLM providers, embeddings, search modes, personas |
| [Security](docs/security.md) | Auth flow, cookie sessions, password hashing |
| [Deployment](docs/deployment.md) | Docker Compose, CI pipelines, production signals |
| [Coding Guidelines](docs/coding-guidelines.md) | Layer rules, linting, type checking config |
| [Design Decisions](docs/design-decisions.md) | Trade-offs, limitations, known issues |
| [ADRs](docs/adr/) | Architecture Decision Records |
