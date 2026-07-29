# Coding Guidelines

> Source of truth: [`apps/api/pyproject.toml`](../apps/api/pyproject.toml), [`apps/api/app/services/__init__.py`](../apps/api/app/services/__init__.py), [`.pre-commit-config.yaml`](../.pre-commit-config.yaml)

---

## 1. Layer Rules

The codebase enforces strict **unidirectional dependencies** between layers:

```
api/ → modules/ → db/
                → services/
```

### Import Policy

| Layer | May Import From | Must NOT Import |
|-------|-----------------|-----------------|
| `api/` (routes) | `modules/`, `core/`, `db/models` (for type hints) | `services/` directly |
| `modules/` (business logic) | `db/`, `services/`, `core/` | `api/` |
| `db/` (models, repos) | `core/` only | `modules/`, `services/`, `api/` |
| `services/` (external integrations) | `core/` only | `modules/`, `db/`, `api/` |

> **Critical**: Services must never contain business rules. Services must never import from `app.modules`. Modules may depend on services; the reverse is forbidden.

---

## 2. Module Structure

Each domain module follows a consistent internal structure:

```
modules/{domain}/
├── router.py     # FastAPI router (only for Recall/Reflect which define their own)
├── service.py    # Business logic, orchestration
├── schemas.py    # Pydantic request/response models
└── tasks.py      # Background task functions (optional)
```

For modules routed through `api/v1/*.py`:
```
api/v1/{domain}.py       # Route definitions
modules/{domain}/
├── service.py
└── schemas.py
```

---

## 3. Python Style (Ruff)

> Config: [`apps/api/pyproject.toml`](../apps/api/pyproject.toml) `[tool.ruff]`

| Setting | Value |
|---------|-------|
| Target version | Python 3.12 |
| Line length | 88 |
| Source roots | `app`, `tests` |
| Quote style | Double |
| Indent style | Space |

### Enabled Lint Rules

| Code | Plugin | Purpose |
|------|--------|---------|
| `E` | pycodestyle | Style errors |
| `W` | pycodestyle | Style warnings |
| `F` | pyflakes | Logical errors |
| `I` | isort | Import sorting |
| `UP` | pyupgrade | Python 3.12+ syntax |
| `B` | flake8-bugbear | Common bug patterns |
| `SIM` | flake8-simplify | Code simplification |
| `C4` | flake8-comprehensions | Better comprehensions |
| `PTH` | flake8-use-pathlib | pathlib over os.path |
| `RUF` | ruff-specific | Ruff's own rules |

### Suppressed Rules

| Code | Reason |
|------|--------|
| `E501` | Line length handled by formatter |
| `B008` | `Depends()` in argument defaults is canonical FastAPI |
| `UP046` | `Generic[T]` preferred for compatibility |

---

## 4. Type Checking (Pyright)

> Config: [`apps/api/pyproject.toml`](../apps/api/pyproject.toml) `[tool.pyright]`

| Setting | Value |
|---------|-------|
| Mode | `strict` |
| Python version | 3.12 |
| Include | `app`, `tests` |
| `reportMissingImports` | `true` |
| `reportMissingTypeStubs` | `false` |
| `reportUnknownMemberType` | `false` |
| `reportUnknownVariableType` | `false` |
| `reportUnknownArgumentType` | `false` |

---

## 5. TypeScript Style

### ESLint

Standard Next.js ESLint configuration with `--max-warnings 0` (zero tolerance).

### Prettier

Format check via `pnpm exec prettier --write .` (runs in `apps/web/`).

### Type Checking

`tsc --noEmit` — full TypeScript type checking without emitting files.

---

## 6. Testing Conventions

| Setting | Value |
|---------|-------|
| Framework | pytest ≥ 8.3 |
| Async mode | `auto` (`asyncio_mode = "auto"`) |
| Test paths | `tests/` |
| Markers | `--strict-markers` |
| Output | `-ra` (show summary of all except passed) |

### Test Isolation

Tests use **transaction rollback** for isolation — no table truncation between tests. The `db_session` fixture:
1. Begins a transaction
2. Overrides `get_db` to share the test session
3. Rolls back on teardown

---

## 7. Repository Pattern

All database access goes through **Repository** classes in `db/repositories/`:

```python
class JournalRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_by_id(self, id: UUID) -> JournalEntry | None: ...
    async def list_by_user(self, user_id: UUID, ...) -> list[JournalEntry]: ...
```

Rules:
- Repositories only handle query construction and execution
- No business logic in repositories
- One repository per primary model (or aggregate root)
- All user-facing queries filter by `user_id`

---

## 8. ORM Model Conventions

| Convention | Implementation |
|------------|---------------|
| All models inherit from `Base` | `DeclarativeBase` in `db/base.py` |
| UUIDs for all PKs | `UUIDMixin` with `gen_random_uuid()` |
| Timestamps on all tables | `TimestampMixin` (`created_at`, `updated_at`) |
| Soft delete on user content | `SoftDeleteMixin` (`deleted_at`) |
| Table names | Explicit `__tablename__` (snake_case, plural) |

---

## 9. Exception Handling

Custom exceptions are raised from services and repositories. Global handlers convert them to consistent HTTP responses:

```python
# In module/service code:
from app.exceptions import NotFoundError
raise NotFoundError("Entry not found")

# Automatically becomes:
# HTTP 404 { "error": "NOT_FOUND", "detail": "Entry not found.", "request_id": "..." }
```

All unhandled exceptions are caught by the global `Exception` handler and return `500 INTERNAL_ERROR` without exposing internal details.

---

## 10. Git Workflow

- **Branches**: `main`, `develop`
- **CI triggers**: Push or PR to `main` or `develop`
- **Pre-commit hooks**: Run on every commit (lint, format, type-check)
- **Concurrency**: CI pipelines cancel in-progress runs for the same branch
