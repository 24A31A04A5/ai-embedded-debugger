# AI Embedded Debugging Platform

A software-only AI engineering assistant for embedded developers. Helps diagnose firmware problems, analyze compiler and serial logs, and produce actionable fixes with structured, evidence-aware reasoning.

**Product requirements:** [`docs/SRS.md`](docs/SRS.md) is the source of truth.

## Repository Structure

```
apps/
  web/          # Next.js 15 frontend with Clerk auth, Monaco Editor
  api/          # FastAPI backend with AI orchestration, RAG, hybrid retrieval
db/             # Alembic migrations and schema (PostgreSQL + pgvector)
docs/           # Architecture decisions, product docs, production checklist
infra/          # CI workflows and deployment config
tests/          # E2E and AI evaluation harness
scripts/        # Developer utility scripts
```

## Prerequisites

- **Node.js** 20+
- **pnpm** 9+
- **Python** 3.12+
- **PostgreSQL with pgvector** (Neon, Supabase, or self-hosted)

## Quick Start

### 1. Clone and configure environment

```bash
cp .env.example .env
```

Edit `.env` and set:
- `DATABASE_URL` - PostgreSQL connection string with pgvector
- `CLERK_SECRET_KEY` - Clerk backend API key
- `GROQ_API_KEY` - Primary GroqCloud text-generation API key
- `GEMINI_API_KEY` - Gemini fallback and default RAG embeddings API key
- `CORS_ORIGINS` - Frontend URL (e.g., `http://localhost:3000`)

See [`apps/api/README.md`](apps/api/README.md) for detailed setup.

### 2. Install frontend tooling

```bash
pnpm install
pnpm lint
pnpm typecheck
pnpm build
```

### 3. Install Python tooling

```bash
python -m venv .venv

# Windows
.venv\Scripts\activate

# macOS/Linux
source .venv/bin/activate

pip install -e ".[dev]"
ruff check apps/api
mypy apps/api
pytest apps/api/tests -v
```

### 4. Run database migrations

```bash
alembic -c db/alembic.ini upgrade head
```

### 5. Run the API

```bash
uvicorn app.main:app --app-dir apps/api --reload --host 127.0.0.1 --port 8000
```

### 6. Run the frontend

```bash
cd apps/web && pnpm dev
```

## Development Status

| Phase | Status | Description |
|-------|--------|-------------|
| Phase 0 | **Complete** | Repo scaffold, CI, FastAPI skeleton, health checks, DB schema |
| Phase 1 | **Complete** | Clerk auth, projects, Next.js app, project dashboard |
| Phase 2 | **Complete** | File upload, code/log input, basic AI debugging |
| Phase 3 | **Complete** | Structured diagnosis, patches, history, feedback |
| Phase 4 | **Complete** | PDF/datasheet ingestion, vector retrieval, grounded answers |
| Phase 5 | **Complete** | Technical ranking, register/pinout/spec chunk boosting |
| Phase 6 | **Complete** | Security hardening, rate limiting, secret redaction, production config |
| Phase 7 | **Complete** | Web Serial API, ESP32 simulation framework |
| Phase 8B | **Complete** | Hybrid retrieval (BM25 + vector with RRF), streaming SSE |
| Phase 9.1 | **Complete** | Monaco Editor integration |
| Phase 9.2 | **Complete** | AI diff preview |
| Phase 9.3 | **Complete** | AI Apply Fix with safety validation |
| Phase 9.4 | **Complete** | Safe undo/redo/revert with per-file history |
| Phase 9.5 | **Complete** | Patch Export for version control |
| Phase 10 | **Complete** | Web Serial + ESP32 simulation (hardware testing pending) |
| Phase 11 | **Complete** | Streaming, hybrid retrieval, reranking |
| Phase 12 | **Complete** | Security review, CI/CD, production readiness, documentation |
| Phase 13 | **Complete** | Final evaluation, demo guide, viva preparation |

## Architecture

See [`docs/architecture/ADR-001-monorepo.md`](docs/architecture/ADR-001-monorepo.md) for technology decisions and rationale.

## Key Features Implemented

### Backend (FastAPI)
- **Authentication**: Clerk JWT verification with project-scoped authorization
- **Project Management**: CRUD with ownership enforcement
- **File Storage**: Local (dev), bounded PostgreSQL (zero-cost: 1 MB per file, 150 MB total by default) or S3-compatible object storage, with path traversal protection
- **AI Debugging**: Structured context assembly with budgets, Groq primary and Gemini fallback
- **RAG Pipeline**: PDF ingestion, chunking, pgvector embeddings, hybrid search (BM25 + vector with RRF)
- **Streaming**: SSE with timeout, heartbeat, client disconnect handling
- **Security**: Rate limiting, secret redaction, input sanitization, security headers
- **Observability**: Request correlation IDs, structured logging, error tracking, analytics
- **Health/Readiness**: Liveness and readiness probes for Kubernetes

### Frontend (Next.js 15)
- **Authentication**: Clerk middleware protecting `/workspace/*` routes
- **Code Editor**: Monaco Editor with syntax highlighting, diff preview
- **AI Integration**: Streaming responses, structured diagnosis display
- **Serial Monitor**: Web Serial API with ESP32 simulation mode
- **Diff/Preview**: Side-by-side diff with accept/reject/undo

## Feature Flags (Environment Variables)

| Flag | Default | Description |
|------|---------|-------------|
| `ENABLE_WEB_SERIAL_SIMULATION` | `false` | Enable simulated ESP32 serial output for development |
| `ENABLE_MOCK_AI_RESPONSES` | `false` | Return mock AI responses (dev only, saves API costs) |
| `ENABLE_RAG_MOCK` | `false` | Mock document retrieval for testing |

> **Important**: Feature flags default to `false` for production safety. Simulated results are **always clearly labeled** in the UI (e.g., "Simulated" badge on serial monitor). Never enable mock/simulation flags in production.

## Production Deployment

See [`docs/PRODUCTION_READINESS_CHECKLIST.md`](docs/PRODUCTION_READINESS_CHECKLIST.md) for the complete production readiness checklist.

Key production requirements:
- `APP_ENV=production`
- `CLERK_SECRET_KEY` configured
- `GROQ_API_KEY` configured for primary text generation
- `GEMINI_API_KEY` configured for fallback and default RAG embeddings
- `CORS_ORIGINS` set to production frontend URL(s)
- `EXPOSE_ERROR_DETAILS=false`
- `STORAGE_BACKEND=postgres` (after migration `007_add_stored_objects`) or `STORAGE_BACKEND=s3` with valid S3 credentials; production refuses `local`
- `CLERK_AUTHORIZED_PARTIES` set to the deployed frontend origin(s); `MAX_REGISTERED_USERS=10`
- `ENABLE_REMOTE_COMPILER_VERIFY=false` (Arduino Uno Verify runs in the browser; ESP32 Verify is not offered online)
- Database connection pool tuned for load
- CI/CD pipeline passing (lint, typecheck, tests, security scans)

## Known limitations

- Verify compiles Arduino Uno / Nano sketches in the browser (avr-gcc 7.3.0 as WebAssembly). Program sizes are from a non-LTO build and can differ slightly from the Arduino IDE.
- ESP32 / ESP8266 Verify is not available online: the Xtensa toolchain is too large for the browser and there is no free sandboxed runner. Compile those locally with the Arduino IDE; AI diagnostics and Web Serial still work.
- With `STORAGE_BACKEND=postgres`, files above the per-file cap (including larger PDFs) are rejected with HTTP 413 until object storage is configured.

## License

Proprietary — all rights reserved.
