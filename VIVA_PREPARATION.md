# AI Embedded Debugger - Viva Preparation Guide

## Executive Summary

The AI Embedded Debugger is a production-ready platform for embedded firmware debugging with AI assistance. It integrates Monaco Editor for code analysis, implements cloud-native health probes, and provides streaming debug responses through a secure FastAPI backend.

---

## Architecture Overview (5 min)

```
┌─────────────────────────────────────────────────────────────────┐
│                    Frontend (Next.js 15)                       │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Monaco      │  │ Code        │  │ Web Serial              │ │
│  │ Editor      │  │ Diff        │  │ Simulation              │ │
│  │ Apply Fix   │  │ Preview     │  │ ESP32 Control           │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
└────────────────────────────┬───────────────────────────────────┘
                             │ REST API
                             ▼
┌─────────────────────────────────────────────────────────────────┐
│                      Backend (FastAPI)                         │
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────────────────┐ │
│  │ Health/     │  │ Debug       │  │ Documents               │ │
│  │ Readiness   │  │ Analysis    │  │ Management              │ │
│  │ Probes      │  │ (Streaming) │  │ (Storage)               │ │
│  └─────────────┘  └─────────────┘  └─────────────────────────┘ │
│         │                │                  │                  │
│         ▼                ▼                  ▼                  │
│  ┌────────────┐   ┌────────────┐   ┌────────────┐             │
│  │ PostgreSQL │   │ Gemini AI  │   │  Local/S3  │             │
│  │ (Database) │   │  API       │   │  Storage   │             │
│  └────────────┘   └────────────┘   └────────────┘             │
└─────────────────────────────────────────────────────────────────┘
```

---

## Key Technical Decisions & Trade-offs

### 1. Monorepo with pnpm Workspace
**Decision**: Single repository with three packages (web, api, evaluation)

**Why**: 
- Simplifies dependency management and versioning
- Enables atomic commits for cross-cutting changes
- Supports zero-install development with pnpm

**Trade-off**: Larger repo size vs. easier cross-package operations

### 2. Hybrid BM25 + Vector Retrieval
**Decision**: Use RRF (Reciprocal Rank Fusion) to combine BM25 and vector scores

**Why**:
- BM25 excels at keyword matching
- Vector search captures semantic similarity
- RRF provides balanced relevance scoring

**Code location**: `app/services/retrieval.py`

### 3. Feature Flags for Mock Responses
**Decision**: Use environment-based feature flags instead of external config service

**Why**:
- No runtime dependency for dev/demo
- Simple to configure and test
- Works offline

**Flags**:
- `ENABLE_MOCK_AI_RESPONSES` - Mock AI responses
- `ENABLE_WEB_SERIAL_SIMULATION` - ESP32 simulation
- `ENABLE_RAG_MOCK` - Mock RAG responses

### 4. Dual Health Endpoints
**Decision**: Provide both `/health` (root) and `/v1/health` (versioned)

**Why**:
- Root `/health` for Kubernetes liveness probes (no DB dependency)
- `/v1/health` for API clients with database connectivity check
- Supports both use cases without breaking changes

### 5. Streaming SSE for Debug Analysis
**Decision**: Server-Sent Events for debug endpoint responses

**Why**:
- Simpler than WebSocket for one-way server-to-client streaming
- Works with existing HTTP infrastructure
- Native browser support without additional libraries

**Implementation**: `app/api/debug_endpoint.py` with `StreamingResponse`

### 6. Per-File Undo History
**Decision**: Maintain history per-file using shallow copy snapshots

**Why**:
- Memory efficient for embedded code bases
- Independent undo/redo per file
- Git-like experience for developers

### 7. Security Headers Middleware
**Decision**: Custom middleware for security headers

**Headers implemented**:
- `X-Content-Type-Options: nosniff`
- `X-Frame-Options: DENY`
- `X-XSS-Protection: 1; mode=block`
- `Referrer-Policy: strict-origin-when-cross-origin`
- `Permissions-Policy: camera=(), microphone=(), geolocation=()`

---

## Design Patterns Used

### 1. Dependency Injection (FastAPI)
```python
def get_db() -> Session:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

@app.get("/items/")
def read_items(db: Session = Depends(get_db)):
    items = db.query(Item).all()
    return items
```

### 2. Circuit Breaker Pattern
Database probe with timeout to prevent cascading failures:
```python
@lru_cache
def probe_database() -> bool:
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return True
    except Exception:
        return False
```

### 3. Middleware Chain
```
Request → Correlation ID → Security Headers → CORS → Router
```

### 4. Feature Flag Pattern
```python
if settings.enable_mock_ai_responses:
    return mock_analysis(user_code)
else:
    return gemini_client.analyze(user_code)
```

---

## Challenges & Solutions

### Challenge 1: Pydantic Settings Import Order
**Problem**: Settings validated at module import time, preventing test mocking

**Solution**: Added default value for `database_url` to prevent validation errors during import

### Challenge 2: Duplicate Router Inclusion
**Problem**: Tests expected both `/health` and `/v1/health` but router only had one prefix

**Solution**: Include health router both at root (for Kubernetes probes) and with `/v1` prefix (for API clients)

### Challenge 3: Monaco Editor Integration
**Problem**: Need to integrate Monaco with Next.js App Router

**Solution**: Created dedicated Monaco wrapper component with proper lifecycle management and error boundaries

### Challenge 4: Web Serial API Permissions
**Problem**: Serial API requires user gesture and secure context

**Solution**: Implemented clear user guidance and fallback to simulation mode

---

## Performance Metrics

### Verified test results (release branch, December 2026)

| Test | Result |
|------|--------|
| API Tests (pytest) | 439 passed, 3 skipped |
| Ruff lint + format | Clean |
| Mypy | No issues |
| Frontend Lint | No errors |
| TypeScript Check | No errors |
| Frontend Unit Tests (Vitest) | 80 passed (13 files) |
| Frontend Build | Successful |

### Benchmark harness output (MOCK / SYNTHETIC — not measured performance)

> These figures come from mock-mode runs (`use_mock: true`, canned responses, no real model
> calls). They prove the harness works, not that the debugger is accurate. If asked in the viva,
> say real-model accuracy has not yet been measured; do not quote these as fix accuracy.

| Metric (mock run) | Result (mock) |
|-------------------|---------------|
| Fix Accuracy (mock) | 100% (prompt_only, full_pipeline) |
| Root Cause (dev, mock) | 55.5% |
| Root Cause (holdout, mock) | 50% |

---

## Security Considerations

### Authentication
- Clerk JWT verification using `clerk-backend-api`
- Session token `azp` (authorized party) checked against an allowlist
  (`CLERK_AUTHORIZED_PARTIES`, else non-wildcard `CORS_ORIGINS`); production fails closed
  with 503 if no non-local origin is configured
- Automatic token refresh and validation
- Request-scoped user identity

### Authorization
- Project-scoped endpoints with ownership checks
- Role-based access control ready pattern

### Data Protection
- Error message sanitization
- No credential leakage in responses
- Request correlation for audit trail

### Rate Limiting
- Sliding window in-memory rate limiter
- Separate limits for AI, general, and upload requests

---

## Production Readiness

### Kubernetes Deployment
```yaml
# readiness-probe.yaml
livenessProbe:
  httpGet:
    path: /health
    port: 8000
  initialDelaySeconds: 10
  periodSeconds: 30

readinessProbe:
  httpGet:
    path: /ready
    port: 8000
  initialDelaySeconds: 5
  periodSeconds: 10
```

### CI/CD Security
- pip-audit for Python dependencies
- npm audit for JavaScript dependencies
- Trivy container scanning

### Documentation
- PRODUCTION_READINESS_CHECKLIST.md
- DEMO_GUIDE.md
- README.md (project overview)

---

## Future Enhancements

1. **Database Connection Pooling**: Implement async with connection pooling
2. **Redis Cache**: Add caching layer for frequent queries
3. **WebSocket Support**: For bidirectional communication
4. **Plugin System**: Extended debug toolchain integrations
5. **Multi-language Support**: Beyond C/C++ for embedded systems

---

## Questions & Answers

**Q: Why BM25 + Vector instead of just Vector?**
A: BM25 provides exact keyword matching which vector search can miss for technical terms and variable names in embedded code. The hybrid approach gives semantic understanding while preserving keyword precision.

**Q: How does the streaming work?**
A: The debug endpoint uses FastAPI's `StreamingResponse` with Server-Sent Events. Each analysis step is sent as a chunk, allowing the UI to update in real-time as the AI generates suggestions.

**Q: What happens when AI API limits are hit?**
A: The system returns structured error responses with appropriate HTTP status codes. Clients can retry with exponential backoff. Rate limiting at 20 requests/minute helps prevent abuse.

**Q: How is undo history managed?**
A: Each file maintains its own history stack. Changes are snapshotted before each modification. This allows independent undo/redo per file while using shallow copies to minimize memory usage.