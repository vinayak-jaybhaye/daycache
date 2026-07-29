# System Architecture

> Source of truth: [`apps/api/app/main.py`](../apps/api/app/main.py), [`apps/api/app/core/`](../apps/api/app/core/), [`infra/docker-compose.yml`](../infra/docker-compose.yml)

---

## 1. Executive Summary

DayCache is an AI-powered, privacy-first journaling platform. It combines traditional rich-text journaling with three AI capabilities:

- **AI Summaries** — Auto-generated entry, daily, weekly, monthly, and yearly summaries.
- **Recall** — Natural language question-answering over a user's journal history via vector search + LLM synthesis, streamed via SSE.
- **Reflect** — Conversational journaling with a customisable AI persona that automatically compiles chat conversations into structured journal entries.

The system is structured as a **monorepo** containing a FastAPI backend, a Next.js frontend, and Docker-based local infrastructure.

---

## 2. High-Level System Context (C4 Level 1)

```mermaid
C4Context
    title System Context Diagram — DayCache

    Person(user, "User", "Writes journal entries, asks Recall questions, chats with Reflect")

    System(daycache, "DayCache Platform", "AI-powered journaling with Recall, Reflect, and Summaries")

    System_Ext(llm, "LLM Provider", "OpenAI / Gemini / Ollama / Grok")
    System_Ext(embedding, "Embedding Provider", "OpenAI / Gemini / Ollama (768-dim vectors)")
    System_Ext(s3, "Object Storage", "S3 / Cloudflare R2 / LocalStack (dev)")

    Rel(user, daycache, "Uses", "HTTPS")
    Rel(daycache, llm, "Generates summaries, Recall answers, Reflect replies")
    Rel(daycache, embedding, "Generates text embeddings for semantic search")
    Rel(daycache, s3, "Stores media uploads (images, videos)")
```

---

## 3. Container Diagram (C4 Level 2)

```mermaid
C4Container
    title Container Diagram — DayCache

    Person(user, "User")

    Container_Boundary(platform, "DayCache Platform") {
        Container(web, "Web App", "Next.js 16, React 19, TypeScript", "SPA served at :3000, proxies /api/* to backend")
        Container(api, "API Server", "FastAPI, Python 3.12, uvicorn", "REST API at :8000, SSE streaming for Recall/Reflect")
        Container(media_worker, "Media Worker", "ARQ, Python", "Processes uploads: thumbnails, blurhash, metadata")
        Container(embedding_worker, "Embedding Worker", "ARQ, Python", "Chunks text and generates vector embeddings")
        Container(ai_worker, "AI Worker", "ARQ, Python", "Generates summaries, evaluates Reflect entries, cron jobs")
        ContainerDb(postgres, "PostgreSQL 16", "pgvector/pgvector:pg16", "Primary data store with pgvector, pg_trgm, citext")
        ContainerDb(redis, "Redis 7", "redis:7-alpine", "Job queues (ARQ), future session cache")
    }

    Rel(user, web, "Browses", "HTTPS")
    Rel(web, api, "Proxies API calls", "HTTP rewrite /api/*")
    Rel(api, postgres, "Reads/Writes", "asyncpg")
    Rel(api, redis, "Enqueues jobs", "ARQ")
    Rel(media_worker, redis, "Polls jobs", "ARQ media_processing_queue")
    Rel(embedding_worker, redis, "Polls jobs", "ARQ embedding_queue")
    Rel(ai_worker, redis, "Polls jobs + cron", "ARQ ai_queue")
    Rel(media_worker, postgres, "Updates media records")
    Rel(embedding_worker, postgres, "Writes chunks + embeddings")
    Rel(ai_worker, postgres, "Writes summaries, Reflect entries")
```

---

## 4. Component Diagram — API Server (C4 Level 3)

```mermaid
graph TB
    subgraph "FastAPI Application (apps/api/app/)"
        MAIN["main.py<br/>App factory & wiring"]

        subgraph "HTTP Layer"
            ROUTER["api/router.py<br/>Root router"]
            V1["api/v1/*.py<br/>Route handlers"]
            DEPS["api/deps.py<br/>FastAPI Depends"]
        end

        subgraph "Core"
            CONFIG["core/config.py<br/>Settings (pydantic-settings)"]
            SECURITY["core/security.py<br/>Argon2id, session tokens"]
            LIFESPAN["core/lifespan.py<br/>Startup/shutdown"]
            LOGGING["core/logging.py<br/>Structured logging"]
        end

        subgraph "Middleware"
            MW_LOG["middleware/logging.py<br/>X-Request-ID, access log"]
        end

        subgraph "Exception Handling"
            EXC["exceptions/base.py<br/>AppException hierarchy"]
            HANDLERS["exceptions/handlers.py<br/>Global error handlers"]
        end

        subgraph "Business Logic (modules/)"
            MOD_AUTH["auth/"]
            MOD_JOURNAL["journal/"]
            MOD_MEDIA["media/"]
            MOD_TAGS["tags/"]
            MOD_COLLECTIONS["collections/"]
            MOD_SEARCH["search/"]
            MOD_AI["ai/"]
            MOD_RECALL["recall/"]
            MOD_REFLECT["reflect/"]
            MOD_EMBED["embeddings/"]
            MOD_SETTINGS["settings/"]
            MOD_USERS["users/"]
        end

        subgraph "Data Layer (db/)"
            MODELS["models/<br/>SQLAlchemy ORM"]
            REPOS["repositories/<br/>Query encapsulation"]
            ENGINE["engine.py<br/>AsyncEngine lifecycle"]
            SESSION["session.py<br/>Session factory + get_db"]
        end

        subgraph "External Services (services/)"
            SVC_LLM["llm/<br/>OpenAI, Gemini, Ollama, Grok, Mock"]
            SVC_EMBED["embeddings/<br/>OpenAI, Gemini, Ollama, Mock"]
            SVC_NOTIFY["notifications/"]
            SVC_OCR["ocr/"]
            SVC_SPEECH["speech/"]
        end

        subgraph "Storage"
            STORAGE["storage/<br/>Local + S3 backends"]
        end

        subgraph "Workers"
            W_MEDIA["workers/media.py"]
            W_EMBED["workers/embedding.py"]
            W_ARQ["workers/arq_settings.py"]
        end
    end

    MAIN --> ROUTER
    MAIN --> LIFESPAN
    MAIN --> HANDLERS
    MAIN --> MW_LOG
    ROUTER --> V1
    V1 --> DEPS
    DEPS --> SESSION
    DEPS --> SECURITY
    V1 --> MOD_AUTH & MOD_JOURNAL & MOD_MEDIA & MOD_TAGS & MOD_COLLECTIONS & MOD_SEARCH & MOD_AI & MOD_RECALL & MOD_REFLECT
    MOD_JOURNAL --> REPOS
    REPOS --> MODELS
    MODELS --> ENGINE
    MOD_AI --> SVC_LLM
    MOD_EMBED --> SVC_EMBED
    MOD_MEDIA --> STORAGE
```

---

## 5. Layer Architecture

The backend follows a strict **4-layer architecture** with unidirectional dependency flow:

```
HTTP Layer (api/)  →  Business Layer (modules/)  →  Data Layer (db/)
                                ↓
                      Services Layer (services/)
```

### Layer Rules (enforced by convention)

| Layer | Responsibility | May Import From |
|-------|---------------|-----------------|
| **HTTP** (`api/`) | Route handlers, request/response validation, dependency injection | `modules/`, `core/` |
| **Modules** (`modules/`) | Business logic, orchestration, schemas | `db/`, `services/`, `core/` |
| **Data** (`db/`) | ORM models, repositories, query encapsulation | `core/` only |
| **Services** (`services/`) | External system integrations (LLM, embeddings, storage) | `core/` only |

> **Critical Rule**: Services must never import from `modules/`. Modules may depend on services; the reverse is forbidden.

---

## 6. Request Lifecycle

```mermaid
sequenceDiagram
    participant Client
    participant CORS as CORS Middleware
    participant ReqLog as Request Logging MW
    participant Router as API Router
    participant Deps as Dependencies
    participant Service as Module Service
    participant Repo as Repository
    participant DB as PostgreSQL

    Client->>CORS: HTTP Request
    CORS->>ReqLog: Pass through
    ReqLog->>ReqLog: Assign X-Request-ID
    ReqLog->>Router: Forward request
    Router->>Deps: Resolve dependencies
    Deps->>Deps: get_current_session (cookie auth)
    Deps->>Deps: get_db (async session)
    Router->>Service: Call business logic
    Service->>Repo: Query/mutate data
    Repo->>DB: SQL via asyncpg
    DB-->>Repo: Result rows
    Repo-->>Service: Domain objects
    Service-->>Router: Response schema
    Router-->>ReqLog: HTTP Response
    ReqLog->>ReqLog: Log access (method, path, status, duration_ms)
    ReqLog-->>Client: Response + X-Request-ID header
```

---

## 7. Data Flow — Media Upload Pipeline

```mermaid
sequenceDiagram
    participant Client
    participant API as FastAPI
    participant Storage as Object Storage
    participant Redis
    participant MediaWorker as Media Worker

    Client->>API: POST /entries/{id}/media/upload
    API->>Storage: generate_presigned_put()
    API->>API: Create Media record (upload_status=PENDING)
    API-->>Client: { media_id, upload_url, upload_expires_at }

    Client->>Storage: PUT file bytes to presigned URL
    Client->>API: POST /entries/{id}/media/{media_id}/confirm
    API->>Storage: object_exists() verification
    API->>API: Mark upload_status=UPLOADED, processing_status=PENDING
    API->>Redis: Enqueue process_media job
    API-->>Client: Updated entry response

    Redis->>MediaWorker: Deliver job
    MediaWorker->>Storage: Download original
    MediaWorker->>MediaWorker: Validate MIME, extract dimensions
    MediaWorker->>MediaWorker: Compute blurhash
    MediaWorker->>MediaWorker: Generate thumbnail (400px JPEG)
    MediaWorker->>Storage: Upload thumbnail
    MediaWorker->>API: Mark processing_status=COMPLETED
```

---

## 8. Data Flow — Embedding Pipeline

```mermaid
sequenceDiagram
    participant API as FastAPI
    participant Redis
    participant EmbedWorker as Embedding Worker
    participant EmbedService as Embedding Provider
    participant DB as PostgreSQL

    API->>Redis: Enqueue process_journal_entry_embeddings
    Note over API: Triggered on entry create/update

    Redis->>EmbedWorker: Deliver job (entry_id, version)
    EmbedWorker->>DB: Load entry content_text
    EmbedWorker->>EmbedWorker: Chunk text (paragraph-aware)
    EmbedWorker->>DB: Upsert JournalChunk records
    EmbedWorker->>EmbedService: Generate embedding vectors (768-dim)
    EmbedService-->>EmbedWorker: float[768] per chunk
    EmbedWorker->>DB: Upsert Embedding records
    EmbedWorker->>DB: Mark embedding_status=COMPLETED
```

---

## 9. Technology Stack

| Layer | Technology | Version Constraint |
|-------|------------|-------------------|
| **Language (Backend)** | Python | ≥ 3.12 |
| **Web Framework** | FastAPI | ≥ 0.115 |
| **ASGI Server** | uvicorn | ≥ 0.34 |
| **ORM** | SQLAlchemy (async) | ≥ 2.0 |
| **Migrations** | Alembic | ≥ 1.18 |
| **Validation** | Pydantic v2 | ≥ 2.10 |
| **Database** | PostgreSQL 16 | pgvector/pgvector:pg16 |
| **Vector Search** | pgvector | ≥ 0.2.0 |
| **Cache / Queue** | Redis 7 | redis:7-alpine |
| **Task Queue** | ARQ | ≥ 0.26 |
| **Password Hashing** | argon2-cffi (Argon2id) | ≥ 23.1.0 |
| **Image Processing** | Pillow | ≥ 11.0 |
| **Object Storage** | aioboto3 (S3/R2) | ≥ 13.0 |
| **Frontend** | Next.js 16, React 19, TypeScript | — |
| **CSS** | Tailwind CSS v4 | — |
| **Python Tooling** | uv, ruff, pyright, pytest | — |
| **JS Tooling** | pnpm, ESLint, Prettier, tsc | — |
| **CI** | GitHub Actions | — |
| **Infrastructure** | Docker Compose | — |
