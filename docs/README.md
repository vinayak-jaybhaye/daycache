# DayCache Documentation

> **Version**: 0.1.0 · **Last updated from codebase**: July 2026

Production-ready documentation for DayCache — an AI-powered, privacy-first journaling platform.

---

## Table of Contents

| # | Document | Description |
|---|----------|-------------|
| 1 | [Architecture](./architecture.md) | System architecture, C4 diagrams, layer responsibilities |
| 2 | [API Reference](./api-reference.md) | Complete REST API — endpoints, inputs, outputs, errors |
| 3 | [Database Schema](./database.md) | All tables, relationships, indexes, enums, extensions |
| 4 | [Configuration](./configuration.md) | Environment variables, feature flags, secrets |
| 5 | [Background Workers](./workers.md) | ARQ workers, queues, cron jobs, idempotency |
| 6 | [AI & Search](./ai-and-search.md) | Embeddings, LLM providers, Recall, Reflect, summaries |
| 7 | [Security & Auth](./security.md) | Authentication, session management, password hashing |
| 8 | [Deployment](./deployment.md) | Infrastructure, Docker Compose, CI/CD pipelines |
| 9 | [Local Development](./local-development.md) | Setup, build, test, troubleshooting |
| 10 | [API Conventions](./api-conventions.md) | Error envelope, pagination, naming conventions |
| 11 | [Coding Guidelines](./coding-guidelines.md) | Layer rules, import policy, style enforcement |
| 12 | [Design Decisions](./design-decisions.md) | Trade-offs, limitations, known issues |
| 13 | [Architecture Decision Records](./adr/) | Formal ADRs for key technical choices |

---

## Quick Reference

```
daycache/
├── apps/
│   ├── api/          FastAPI backend (Python 3.12+)
│   │   ├── app/      Application source
│   │   │   ├── api/          HTTP route handlers
│   │   │   ├── core/         Config, security, logging, lifespan
│   │   │   ├── db/           ORM models, repositories, engine
│   │   │   ├── exceptions/   Error hierarchy & global handlers
│   │   │   ├── middleware/   Request logging middleware
│   │   │   ├── modules/      Business logic (service + schema per domain)
│   │   │   ├── services/     External integrations (LLM, embeddings, OCR)
│   │   │   ├── storage/      Object storage abstraction (local/S3)
│   │   │   └── workers/      ARQ background task definitions
│   │   ├── migrations/       Alembic migration versions
│   │   └── tests/            pytest async test suite
│   ├── web/          Next.js 16 frontend (TypeScript, React 19)
│   └── mobile/       React Native (future placeholder)
├── docs/             This documentation
├── infra/            Docker Compose, Postgres init, Redis config
├── .github/          GitHub Actions CI workflows
├── Makefile          Developer command shortcuts
├── pyproject.toml    uv workspace root
└── pnpm-workspace.yaml  pnpm workspace root
```
