# Security, Authentication & Authorization

> Source of truth: [`apps/api/app/core/security.py`](../apps/api/app/core/security.py), [`apps/api/app/api/deps.py`](../apps/api/app/api/deps.py), [`apps/api/app/modules/auth/`](../apps/api/app/modules/auth/), [`apps/api/app/middleware/logging.py`](../apps/api/app/middleware/logging.py)

---

## 1. Authentication Model

DayCache uses **HTTP-only cookie-based sessions** — **no JWT**.

```mermaid
flowchart LR
    A[Login Request<br/>email + password] --> B[Verify Argon2id hash]
    B --> C[Generate session token<br/>secrets.token_urlsafe 32 bytes]
    C --> D[Hash token with SHA-256]
    D --> E[Store hash in sessions table]
    C --> F[Set HttpOnly cookie<br/>daycache_session]
    F --> G[Client stores cookie<br/>browser-managed]
```

### Session Chain

```
User → Device → Session → Cookie
```

- Each user has one or more **Devices** (installation_id + platform)
- Each device has one or more **Sessions** (token_hash + expiry)
- Sessions are resolved from the `daycache_session` cookie on every authenticated request

---

## 2. Password Security

> Source: [`core/security.py`](../apps/api/app/core/security.py)

| Aspect | Implementation |
|--------|---------------|
| **Algorithm** | Argon2id (via `argon2-cffi`) |
| **Parameters** | Library defaults (recommended by OWASP) |
| **Storage** | `users.password_hash` column |
| **Nullable** | Yes — OAuth-only accounts have no password |

```python
# Hashing
hash_password(plain: str) -> str  # Argon2id hash

# Verification
verify_password(plain: str, hashed: str) -> bool  # Constant-time comparison
```

---

## 3. Session Token Security

| Aspect | Implementation |
|--------|---------------|
| **Generation** | `secrets.token_urlsafe(32)` — 32 bytes, 43-char URL-safe base64 |
| **Database Storage** | SHA-256 hash of the raw token (`hash_session_token()`) |
| **Lookup** | Hash the cookie value, look up `sessions.token_hash` |
| **Expiry** | `SESSION_TTL` (default: 30 days), checked on every request |

This design prevents token leakage even in case of database read access — the raw token never touches the database.

---

## 4. Cookie Configuration

> Source: [`core/config.py`](../apps/api/app/core/config.py), [`api/v1/auth.py`](../apps/api/app/api/v1/auth.py)

| Attribute | Value | Notes |
|-----------|-------|-------|
| `HttpOnly` | Always `true` | Prevents JavaScript access |
| `Secure` | `true` only in production | Computed as `SESSION_COOKIE_SECURE AND APP_ENV == "production"` |
| `SameSite` | `lax` (configurable) | CSRF mitigation |
| `Domain` | `null` (configurable) | — |
| `Path` | `/` | — |
| `Expires` | Session expiry timestamp | — |

> **Note**: The `Secure` flag is always `false` in development/test environments, regardless of the `SESSION_COOKIE_SECURE` setting value, to allow cookie transmission over HTTP during local development.

---

## 5. Authentication Flow (Request Lifecycle)

> Source: [`api/deps.py`](../apps/api/app/api/deps.py)

```mermaid
sequenceDiagram
    participant Client
    participant Deps as get_current_session()
    participant DB as PostgreSQL

    Client->>Deps: Request with daycache_session cookie
    Deps->>Deps: Extract cookie value
    alt No cookie
        Deps-->>Client: 401 UNAUTHORIZED
    end
    Deps->>Deps: SHA-256 hash the token
    Deps->>DB: SELECT session WHERE token_hash = ?
    alt Session not found
        Deps-->>Client: 401 UNAUTHORIZED
    end
    alt Session expired
        Deps->>DB: DELETE expired session
        Deps-->>Client: 401 UNAUTHORIZED
    end
    Deps->>Deps: Update last_used_at (throttled to 5-min intervals)
    Deps->>Deps: Update device.last_seen_at
    Deps-->>Client: Authenticated ✓
```

### Access Tracking Throttle

To avoid excessive write traffic, `last_used_at` (session) and `last_seen_at` (device) are only updated if the last update was more than **5 minutes** ago.

---

## 6. Authorization Model

DayCache uses **ownership-based authorization** — every resource is scoped to the authenticated user. There is no role-based access control (RBAC).

| Rule | Implementation |
|------|---------------|
| All data queries filter by `user_id` | Repository-level WHERE clauses |
| Cross-user access | Not possible — all repositories require `user_id` |
| Admin roles | Not evident from the codebase |

### Public Endpoints (No Auth)

| Endpoint | Purpose |
|----------|---------|
| `GET /api/v1/health` | Liveness probe |
| `GET /api/v1/ready` | Readiness probe |
| `POST /api/v1/auth/register` | Account registration |
| `POST /api/v1/auth/login` | Authentication |

All other endpoints require a valid session cookie.

---

## 7. Session Management

| Operation | Endpoint | Behavior |
|-----------|----------|----------|
| List active sessions | `GET /auth/sessions` | Shows all unexpired sessions with device info |
| List devices | `GET /auth/devices` | Groups sessions by device |
| Revoke specific session | `DELETE /auth/sessions/{id}` | Deletes session; clears cookie if current |
| Revoke all others | `DELETE /auth/sessions` | Deletes all sessions except current |
| Logout | `POST /auth/logout` | Revokes current session, clears cookie |

---

## 8. CORS Configuration

> Source: [`main.py`](../apps/api/app/main.py)

```python
CORSMiddleware(
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
```

Origins are configured via `CORS_ORIGINS` / `API_CORS_ORIGINS` (comma-separated string or list).

---

## 9. Observability

### Request Logging

> Source: [`middleware/logging.py`](../apps/api/app/middleware/logging.py)

Every request is logged with:

| Field | Source |
|-------|--------|
| `request_id` | `X-Request-ID` header or auto-generated UUID |
| `method` | HTTP method |
| `path` | Request path |
| `status` | Response status code |
| `duration_ms` | Request processing time |
| `client_ip` | From `X-Forwarded-For` or direct client |
| `user_agent` | `User-Agent` header |

The `request_id` is:
- Stored in a `ContextVar` (accessible to exception handlers)
- Attached to the response as `X-Request-ID` header
- Included in all error response bodies

### Log Level by Status

| Status Range | Log Level |
|-------------|-----------|
| 2xx, 3xx | `INFO` |
| 4xx | `WARNING` |
| 5xx | `ERROR` |

### Logging Format

| Environment | Format |
|-------------|--------|
| `development` | `%(asctime)s \| %(levelname)-8s \| %(name)s \| %(message)s` |
| `staging` / `production` | JSON structured: `{"time", "level", "logger", "message"}` |

### Suppressed Loggers

- `uvicorn.access` — Propagation disabled (custom middleware handles access logging)
- `sqlalchemy.engine` — Set to `WARNING` (unless `LOG_LEVEL=DEBUG`)

---

## 10. Input Validation

- All request bodies validated via **Pydantic v2** models
- Validation errors return `422 VALIDATION_ERROR` with field-level details
- Email comparisons use `CITEXT` (case-insensitive at database level)
- Tag and collection names enforced lowercase via `CHECK(name = lower(name))`
- Mood intensity constrained to 1–10 via `CHECK(intensity BETWEEN 1 AND 10)`
- Media MIME types validated against magic bytes during worker processing
- `SECRET_KEY` validated for minimum 32-character length on startup

---

## 11. Data Protection

| Mechanism | Scope |
|-----------|-------|
| Soft delete (`deleted_at`) | Users, journal entries |
| Cascade delete | All child records when parent is deleted |
| Password hash (Argon2id) | User passwords |
| Token hash (SHA-256) | Session tokens in database |
| Presigned URLs | Media files (time-limited access) |
| `SecretStr` | API keys and secrets in config (prevents logging) |
