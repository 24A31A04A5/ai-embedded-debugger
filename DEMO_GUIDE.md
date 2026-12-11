# AI Embedded Debugger - Demo Guide

## Phase 13: Final Evaluation & Demonstration

### Overview
This demo showcases the AI Embedded Debugger platform - a full-stack solution for embedded firmware debugging with AI assistance, Monaco Editor integration, and hardware simulation.

---

## Quick Start

### Prerequisites
- Node.js 18+ and pnpm
- Python 3.11+ with dependencies installed
- (Optional) Clerk auth keys, Gemini API key for full features

### Running the Demo

```bash
# Clone and install
cd ai-embedded-debugger
pnpm install

# Install API dependencies (from repo root)
cd apps/api
pip install -r requirements.txt

# Start API server (in one terminal)
uvicorn app.main:app --reload --port 8000

# Start web app (in another terminal)
cd ../../apps/web
pnpm dev
```

The application will be available at:
- **Web App**: http://localhost:3000
- **API**: http://localhost:8000
- **API Docs**: http://localhost:8000/docs

---

## Demo Walkthrough

### 1. Health Check & Production Readiness (2 min)

Navigate to http://localhost:3000

**Key Features to Highlight:**
- Root health endpoint: `GET /health` - Kubernetes liveness probe
- Versioned health: `GET /v1/health` - API compatibility endpoint
- Readiness probe: `GET /ready` - Kubernetes readiness with database check
- `/v1/ready` - Versioned readiness endpoint

**What to Say:**
> "The platform is production-ready with Kubernetes-native health and readiness probes. The API supports both root-level `/health` for quick liveness checks and `/v1/health` for versioned API compatibility."

### 2. Monaco Editor Integration (3 min)

Navigate to http://localhost:3000/workspace

**Key Features to Highlight:**
- Full Monaco Editor with syntax highlighting
- Code diff preview with AI-generated suggestions
- "Apply Fix" button with safety validation
- Per-file undo/redo/revert history
- Patch export for version control

**Demo Actions:**
1. Click "New Debug Session"
2. Enter sample C code with a bug (e.g., null pointer dereference)
3. Click "Analyze with AI"
4. View the diff preview showing suggested fix
5. Click "Apply Fix" and verify the change

### 3. AI Debug Analysis (2 min)

**Key Features to Highlight:**
- Hybrid retrieval: BM25 + vector search with RRF scoring
- Streaming SSE responses for real-time analysis
- Mock responses mode for demo without API keys

**Demo Actions (if API keys available):**
1. Load sample embedded C code
2. Submit debug request
3. Watch streaming response with step-by-step analysis

**Demo Actions (without API keys):**
1. Enable mock mode via feature flag
2. Demonstrate the mock response flow

### 4. Web Serial & ESP32 Simulation (2 min)

**Key Features to Highlight:**
- Web Serial API integration for live hardware debugging
- ESP32 simulation mode for testing without hardware
- Real-time debug output capture

**Demo Actions:**
1. Go to Serial Monitor section
2. Enable "ESP32 Simulation" feature flag
3. Connect simulated device
4. Show live output streaming

### 5. Production Security & Rate Limiting (1 min)

**Key Features to Highlight:**
- Security headers middleware (X-Content-Type-Options, X-Frame-Options, etc.)
- Clerk JWT authentication
- Request rate limiting (20 AI req/min, 120 general req/min)
- Error sanitization - no credential leakage

---

## Feature Flags

The platform includes these feature flags for production safety:

| Flag | Default | Purpose |
|------|---------|---------|
| `ENABLE_MOCK_AI_RESPONSES` | false | Mock AI for demo/testing |
| `ENABLE_WEB_SERIAL_SIMULATION` | false | Simulate ESP32 without hardware |
| `ENABLE_RAG_MOCK` | false | Mock RAG responses |

Enable in `.env.local`:
```bash
ENABLE_MOCK_AI_RESPONSES=true
ENABLE_WEB_SERIAL_SIMULATION=true
```

---

## API Endpoints

### Health & Readiness
| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | /health | Root liveness (no db check) |
| GET | /v1/health | Versioned health with db check |
| GET | /ready | Readiness probe (503 if db down) |
| GET | /v1/ready | Versioned readiness |

### Debug
| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | /v1/projects/{id}/debug | Debug analysis request |

### Documents
| Method | Endpoint | Purpose |
|--------|----------|---------|
| POST | /v1/projects/{id}/documents | Upload document for analysis |

---

## Production Checklist

Before production deployment:
- [ ] Generate production Clerk keys and configure
- [ ] Obtain Gemini API key for AI features
- [ ] Configure CORS origins for production domain
- [ ] Set up PostgreSQL database
- [ ] Configure S3 storage (optional)
- [ ] Disable all mock/feature flag modes
- [ ] Run `pip-audit` for dependency security scan
- [ ] Run `npm audit` for frontend dependencies
- [ ] Configure Kubernetes ingress with proper TLS

See `PRODUCTION_READINESS_CHECKLIST.md` for detailed steps.

---

## Troubleshooting

| Issue | Solution |
|-------|----------|
| Health check failing | Ensure database is reachable |
| AI features not working | Check GEMINI_API_KEY is set |
| Web Serial not working | Use Chrome/Edge, connect in person on localhost or 127.0.0.1 |
| CORS errors | Update CORS_ORIGINS environment variable |

---

## Benchmark Harness Output (MOCK / SYNTHETIC — not measured performance)

> **Do not present these as accuracy results.** The numbers below come from benchmark runs in
> mock mode (`use_mock: true`): canned responses, no real model calls, near-zero latency. They
> only show that the benchmark harness runs end to end. Real-model accuracy has not been
> measured for this release, so there is no supported real-world fix accuracy figure.

| Metric (mock run) | prompt_only (mock) | full_pipeline (mock) |
|-------------------|--------------------|----------------------|
| Fix Accuracy (mock) | 100% | 100% |
| Root Cause Accuracy (mock) | 55.5% | 55.5% |
| Avg Latency (mock, no model call) | 0.06s | 0.06s |

## Technical Highlights

1. **Hybrid Retrieval**: BM25 + Vector with RRF scoring for accurate document retrieval
2. **Streaming API**: SSE-based responses for real-time debug analysis
3. **Safety Validation**: All code changes require validation before applying
4. **Per-File History**: Git-like undo/redo for each file independently
5. **Patch Export**: Generate diffs compatible with version control systems