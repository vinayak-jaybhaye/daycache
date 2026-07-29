# AI & Search

> Source of truth: [`apps/api/app/services/llm/`](../apps/api/app/services/llm/), [`apps/api/app/services/embeddings/`](../apps/api/app/services/embeddings/), [`apps/api/app/modules/search/`](../apps/api/app/modules/search/), [`apps/api/app/modules/recall/`](../apps/api/app/modules/recall/), [`apps/api/app/modules/reflect/`](../apps/api/app/modules/reflect/), [`apps/api/app/modules/ai/`](../apps/api/app/modules/ai/)

---

## 1. AI Provider Architecture

DayCache uses a **provider abstraction** for both LLM and embedding services. Providers are resolved at runtime from settings.

```mermaid
graph TB
    subgraph "LLM Providers (services/llm/)"
        LLM_FACTORY["get_llm_provider()"]
        LLM_OPENAI["OpenAILLMProvider"]
        LLM_GEMINI["GeminiLLMProvider"]
        LLM_OLLAMA["OllamaLLMProvider"]
        LLM_GROK["GrokLLMProvider"]
        LLM_MOCK["MockLLMProvider"]

        LLM_FACTORY --> LLM_OPENAI
        LLM_FACTORY --> LLM_GEMINI
        LLM_FACTORY --> LLM_OLLAMA
        LLM_FACTORY --> LLM_GROK
        LLM_FACTORY --> LLM_MOCK
    end

    subgraph "Embedding Providers (services/embeddings/)"
        EMB_FACTORY["get_embedding_generator()"]
        EMB_OPENAI["OpenAI Embeddings"]
        EMB_GEMINI["Gemini Embeddings"]
        EMB_OLLAMA["Ollama Embeddings"]
        EMB_MOCK["Mock Embeddings"]

        EMB_FACTORY --> EMB_OPENAI
        EMB_FACTORY --> EMB_GEMINI
        EMB_FACTORY --> EMB_OLLAMA
        EMB_FACTORY --> EMB_MOCK
    end
```

### LLM Provider Selection

| `AI_LLM_PROVIDER` | Class | API Key Source |
|--------------------|-------|---------------|
| `mock` | `MockLLMProvider` | None |
| `openai` | `OpenAILLMProvider` | `AI_LLM_API_KEY` |
| `gemini` | `GeminiLLMProvider` | `AI_LLM_API_KEY` |
| `ollama` | `OllamaLLMProvider` | None (local) |
| `grok` / `xai` | `GrokLLMProvider` | `AI_LLM_API_KEY` |

### Embedding Provider Selection

| `AI_EMBEDDING_PROVIDER` | API Key Source |
|--------------------------|---------------|
| `mock` | None — generates dummy 768-dim float arrays |
| `openai` | `OPENAI_API_KEY` |
| `gemini` | `GEMINI_API_KEY` |
| `ollama` | None (local service at `OLLAMA_BASE_URL`) |

### Dependency Rule

> Services (`services/`) must never import from `modules/`. They expose stable interfaces consumed by business logic.

---

## 2. Search System

### Search Modes

| Mode | Implementation | Index Used |
|------|---------------|-----------|
| **`instant`** | PostgreSQL full-text search (`tsvector`) + `pg_trgm` trigram matching | `idx_entries_search` (GIN), `idx_entries_title_trgm` (GIN trigram) |
| **`semantic`** | pgvector cosine similarity on 768-dim embeddings | `idx_embeddings_vector` (IVFFlat, lists=100) |
| **`hybrid`** | Combines both with score fusion | Both indexes |

### Data Pipeline

```mermaid
flowchart LR
    A[Entry Created/Updated] --> B[content_text extracted]
    B --> C[search_vector generated<br/>tsvector for instant search]
    B --> D[Embedding Worker enqueued]
    D --> E[Text chunked into JournalChunks]
    E --> F[768-dim embedding per chunk]
    F --> G[Stored in embeddings table<br/>IVFFlat indexed]
```

### Vector Index Configuration

- **Dimensions**: 768
- **Algorithm**: IVFFlat
- **Distance function**: Cosine (`vector_cosine_ops`)
- **Lists**: 100

---

## 3. AI Summaries

### Generation Flow

```mermaid
sequenceDiagram
    participant Client
    participant API
    participant SummaryRepo
    participant AISummaryService
    participant LLM as LLM Provider

    Client->>API: GET /ai/summaries/entry/{id}
    API->>SummaryRepo: get_latest(scope=ENTRY)
    alt Cached summary with matching content_hash
        SummaryRepo-->>API: Cached summary
    else Missing or stale
        API->>AISummaryService: generate_summary()
        AISummaryService->>LLM: Generate with system prompt
        LLM-->>AISummaryService: Structured response
        AISummaryService->>SummaryRepo: Save new summary
    end
    API-->>Client: SummaryResponse
```

### Staleness Detection

Summaries use `content_hash` (SHA-256) to detect when content has changed:
- **Entry scope**: Hash of `content_text`
- **Day scope**: Hash of all entry hashes concatenated
- **Week/Month/Year**: Always regenerated on request (no hash comparison for period scopes)

### Summary Structure

Every summary includes:
- `content` — Natural language summary
- `highlights` — Key moments/events (JSON array)
- `challenges` — Difficulties identified (JSON array)
- `themes` — Recurring topics (JSON array)
- `mood_analysis` — Emotional analysis (JSON object)
- `provider` / `model` / `prompt_version` — Traceability metadata

---

## 4. Recall (RAG Q&A)

### Architecture

Recall implements a **Retrieval-Augmented Generation** pattern:

```mermaid
sequenceDiagram
    participant User
    participant API
    participant RecallService
    participant EmbeddingProvider
    participant DB as PostgreSQL
    participant LLM

    User->>API: POST /recall/messages
    API->>RecallService: handle_message_pipeline()
    RecallService->>DB: Save user message
    RecallService->>EmbeddingProvider: Embed query
    EmbeddingProvider-->>RecallService: query_vector[768]
    RecallService->>DB: Vector similarity search<br/>(cosine distance, threshold 0.5)
    DB-->>RecallService: Top-K relevant chunks
    RecallService->>LLM: Generate answer with context
    LLM-->>RecallService: Streaming tokens
    RecallService->>DB: Save assistant message + retrieved_entries
    RecallService-->>User: SSE stream
```

### Key Properties

- One session per user (permanent)
- Messages stored with `role` (`user` / `assistant`)
- Retrieved entries stored as JSONB on the assistant message
- Relevance threshold: `RECALL_RELEVANCE_THRESHOLD` (default: 0.5)
- Rate limit: `RECALL_RATE_LIMIT` (default: 20)
- Deleting a user message also deletes its paired assistant response

---

## 5. Reflect (Conversational Journaling)

### Architecture

```mermaid
sequenceDiagram
    participant User
    participant API
    participant ReflectService
    participant LLM as Streaming LLM
    participant Redis
    participant AIWorker
    participant DB

    User->>API: POST /reflect/messages
    API->>ReflectService: handle_message_pipeline()
    ReflectService->>DB: Save user message
    ReflectService->>LLM: Stream response (persona-aware)
    LLM-->>User: SSE stream tokens
    ReflectService->>DB: Save assistant message
    ReflectService->>Redis: Enqueue evaluate_reflect_entry

    Redis->>AIWorker: evaluate_reflect_entry job
    AIWorker->>AIWorker: Check readiness criteria
    alt Conversation ready for entry
        AIWorker->>LLM: Generate journal entry from conversation
        AIWorker->>DB: Create JournalEntry + ReflectEntry
    end
```

### Personas

Reflect uses configurable AI personas that define the conversational personality. Each persona has a `personality` prompt injected into the system message.

| Persona | Tagline |
|---------|---------|
| **Mira** (default) | Warm and empathetic |
| **Sage** | Calm and philosophical |
| **Echo** | Curious and playful |
| **Jour** | Quiet and poetic |
| **Nova** | Bright and encouraging |
| **Cache** | Chaotic and unforgettable |

Users select their persona via `user_settings.ai_persona_name`.

### Reflect-Specific Models

Reflect uses **three separate model slots** for different tasks:

| Setting | Purpose | Latency Requirement |
|---------|---------|-------------------|
| `AI_REFLECT_STREAM_MODEL` | Real-time chat replies | Low latency |
| `AI_REFLECT_EVAL_MODEL` | Background YES/NO readiness check | Cheap, fast |
| `AI_REFLECT_GEN_MODEL` | Synthesize conversation into journal entry | High prose quality |

### Auto-Entry Generation

The AI Worker evaluates each conversation after a message and decides if the conversation is "ready" to be compiled into a journal entry. The evaluation model makes a binary YES/NO decision. If YES, the generation model synthesizes the full conversation into a structured `JournalEntry` and creates a `ReflectEntry` linking the session to the journal entry for that date.

### Key Properties

- One session per user (permanent)
- Messages scoped by `date`
- One auto-generated journal entry per day per session (unique constraint)
- Messages ordered by `created_at ASC`
