# Production Readiness Checklist

This document tracks the readiness of the AI Embedded Debugging Platform for production deployment. Each item should be verified before deploying to production.

## 1. Security

### Authentication & Authorization
- [ ] **Clerk authentication configured** - `CLERK_SECRET_KEY` set in production environment
- [ ] **JWT verification working** - Clerk token validation on all protected endpoints
- [ ] **Project isolation enforced** - All routers use `get_project_for_user` dependency
- [ ] **No cross-user data leakage** - Verified by security tests (test_security_hardening.py)

### Input Validation & Sanitization
- [ ] **Filename sanitization** - `sanitize_filename()` prevents path traversal (Windows + POSIX)
- [ ] **Storage containment** - `LocalStorageService` blocks `../` and sibling folder bypasses
- [ ] **Secret redaction** - `sanitize_secrets()` redacts Groq/Gemini keys, Clerk keys, Bearer tokens, AWS secrets
- [ ] **Error sanitization** - `sanitize_error_detail()` prevents credential leakage in error responses
- [ ] **Payload size limits** - Pydantic models enforce max lengths (e.g., 10,000 chars for questions)

### Security Headers
- [ ] **X-Content-Type-Options: nosniff** - Applied via SecurityHeadersMiddleware
- [ ] **X-Frame-Options: DENY** - Applied via SecurityHeadersMiddleware
- [ ] **X-XSS-Protection: 1; mode=block** - Applied via SecurityHeadersMiddleware
- [ ] **Referrer-Policy: strict-origin-when-cross-origin** - Applied via SecurityHeadersMiddleware
- [ ] **Permissions-Policy** - Restricts camera, microphone, geolocation

### Rate Limiting
- [ ] **General API rate limit** - 120 req/min per IP
- [ ] **AI endpoint rate limit** - 20 req/min per user
- [ ] **Upload rate limit** - 30 req/min per user
- [ ] **In-memory sliding window** - Implemented in `RateLimitChecker`

### Dependency Security
- [ ] **pip-audit passes** - No HIGH/CRITICAL vulnerabilities in Python dependencies
- [ ] **npm audit passes** - No HIGH/CRITICAL vulnerabilities in production Node dependencies
- [ ] **Trivy scan passes** - No HIGH/CRITICAL filesystem vulnerabilities

## 2. Configuration & Environment

### Required Production Environment Variables
- [ ] `DATABASE_URL` - PostgreSQL connection string (Neon or managed PostgreSQL)
- [ ] `CLERK_SECRET_KEY` - Clerk backend API secret key
- [ ] `GROQ_API_KEY` - Primary AI text-generation API key
- [ ] `GEMINI_API_KEY` - Gemini fallback and default RAG embeddings API key
- [ ] `AI_PROVIDER=groq` - Primary text-generation provider
- [ ] `AI_FALLBACK_PROVIDER=gemini` - Optional transient-failure fallback
- [ ] `CORS_ORIGINS` - Production frontend URL(s), NOT development defaults
- [ ] `APP_ENV=production` - Enables production mode
- [ ] `EXPOSE_ERROR_DETAILS=false` - Prevents error detail leakage

### Optional but Recommended
- [ ] `LOG_LEVEL=INFO` or `WARNING` - Appropriate production logging level
- [ ] `STORAGE_BACKEND=postgres` (zero-cost, bounded: 1 MB per file, 150 MB total by default; needs migration 007) or `STORAGE_BACKEND=s3` (with S3 credentials). Never `local` on hosts without a persistent disk.
- [ ] `S3_ENDPOINT_URL`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET_NAME`, `S3_REGION` - S3 configuration
- [ ] `DATABASE_POOL_SIZE`, `DATABASE_MAX_OVERFLOW`, `DATABASE_POOL_RECYCLE` - Tuned for production load

### Configuration Validation
- [ ] **Startup warnings** - Lifespan logs warnings for missing production config
- [ ] **Database URL normalization** - Handles `postgres://`, `postgresql://`, `postgresql+psycopg://`
- [ ] **CORS parsing** - Accepts comma-separated string, JSON array, or list

## 3. Database & Migrations

### Schema & Migrations
- [ ] **Alembic migrations apply cleanly** - `alembic upgrade head` succeeds
- [ ] **Migrations are reversible** - `alembic downgrade base` succeeds
- [ ] **No pending migrations** - All model changes have corresponding migrations
- [ ] **Foreign keys and cascades** - Proper referential integrity (User→Project→Files/Sessions/Documents)

### Connection Pooling
- [ ] **Pool pre-ping enabled** - Handles stale connections
- [ ] **Pool size configured** - `database_pool_size` (default 5)
- [ ] **Max overflow configured** - `database_max_overflow` (default 10)
- [ ] **Pool recycle configured** - `database_pool_recycle` (default 300s)

### Data Integrity
- [ ] **Soft deletes where appropriate** - Projects have `status` field
- [ ] **Timestamps with timezone** - All datetime fields use UTC
- [ ] **UUID primary keys** - All tables use UUIDs

## 4. API & Backend

### Health & Readiness Endpoints
- [ ] **Liveness probe** - `GET /v1/health/liveness` returns 200 if process alive
- [ ] **Readiness probe** - `GET /v1/health/readiness` checks DB + config, returns 503 if not ready

### Error Handling
- [ ] **Global exception handler** - Catches unhandled exceptions, logs with request ID, returns sanitized error
- [ ] **Validation error handling** - Returns 422 with field-level details
- [ ] **HTTP exception handling** - Preserves standard HTTP status codes
- [ ] **Request correlation IDs** - `X-Request-ID` header on all responses

### API Versioning
- [ ] **All endpoints under `/v1/`** - Versioned API prefix
- [ ] **OpenAPI docs disabled in production** - `openapi_url=None`, `docs_url=None`, `redoc_url=None`

### Observability
- [ ] **Structured logging** - JSON format with request IDs
- [ ] **Error tracking** - `ErrorTracker` captures exceptions with context
- [ ] **Analytics events** - Debug requests, completions, failures tracked
- [ ] **Latency metrics** - AI request latency tracked in milliseconds

## 5. Frontend

### Build & Type Safety
- [ ] **TypeScript compiles** - `pnpm typecheck` passes (no `any` leaks)
- [ ] **ESLint passes** - `pnpm lint` passes
- [ ] **Production build succeeds** - `pnpm build` completes without errors

### Authentication
- [ ] **Clerk middleware protects `/workspace/*`** - Unauthenticated users redirected to sign-in
- [ ] **API routes protected** - Frontend API calls include auth tokens

### Security
- [ ] **No secrets in frontend bundle** - All API keys stay server-side
- [ ] **Content Security Policy** - Consider adding CSP headers (future enhancement)

## 6. AI & RAG Pipeline

### AI Integration
- [ ] **Configured AI provider keys** - Server-side only, never exposed to frontend
- [ ] **Structured output** - AI responses parsed as JSON with schema validation
- [ ] **Streaming support** - SSE streaming with timeout, heartbeat, disconnect handling
- [ ] **Token usage tracking** - Per-request token counts logged

### RAG / Retrieval
- [ ] **Vector search works** - pgvector cosine similarity search
- [ ] **Hybrid search works** - BM25 + vector with RRF (Phase 11.2)
- [ ] **Document isolation** - Retrieval scoped to project_id
- [ ] **Technical ranking** - Register/pinout/spec chunks boosted for embedded queries

### Safety & Guardrails
- [ ] **No hardware execution claims** - AI never claims to have run code or inspected hardware
- [ ] **Uncertainty acknowledged** - Low-confidence responses explicitly state uncertainty
- [ ] **Safety warnings** - High-risk suggestions include conservative warnings
- [ ] **Simulated results labeled** - Web Serial simulation clearly marked as simulated

## 7. File Storage

### Local Storage (Development)
- [ ] **Path traversal blocked** - `LocalStorageService` validates all paths
- [ ] **Sibling folder bypass blocked** - Prevents `../storage_sibling/` attacks
- [ ] **File size limits** - `max_upload_size_mb` enforced (default 10MB)

### S3 Storage (Production)
- [ ] **Presigned URLs** - Direct browser-to-S3 uploads
- [ ] **Server-side encryption** - SSE-S3 or SSE-KMS enabled
- [ ] **Bucket policies** - Private bucket, no public access
- [ ] **Lifecycle rules** - Cleanup of abandoned uploads

## 8. CI/CD Pipeline

### Continuous Integration
- [ ] **Frontend job** - Lint, typecheck, build, npm audit
- [ ] **API job** - Ruff, mypy, pytest, pip-audit
- [ ] **Migrations job** - Apply + downgrade on PostgreSQL
- [ ] **Security job** - Trivy filesystem scan, SARIF upload to GitHub Security

### Branch Protection
- [ ] **main branch protected** - Requires PR reviews, CI passing
- [ ] **No direct pushes to main** - All changes via PR

### Artifacts
- [ ] **pip-audit report uploaded** - Available for review
- [ ] **Trivy results uploaded** - Available in GitHub Security tab

## 9. Monitoring & Operations

### Logging
- [ ] **Structured JSON logs** - Parseable by log aggregators
- [ ] **Request ID correlation** - Trace requests across services
- [ ] **Log levels appropriate** - DEBUG in dev, INFO/WARNING in prod

### Metrics (Future Enhancement)
- [ ] **Prometheus metrics endpoint** - `/metrics` for scraping
- [ ] **Custom business metrics** - AI request volume, error rates, latency percentiles
- [ ] **Database metrics** - Pool usage, query latency

### Alerting (Future Enhancement)
- [ ] **High error rate alert** - > 5% 5xx errors over 5 minutes
- [ ] **High latency alert** - P95 > 2s for non-AI endpoints
- [ ] **Database connection pool exhaustion** - Pool usage > 80%
- [ ] **AI provider failures** - Groq/Gemini provider error rate spike

## 10. Documentation

### API Documentation
- [ ] **OpenAPI schema accurate** - Matches actual endpoint contracts
- [ ] **Example requests/responses** - For key endpoints
- [ ] **Authentication documented** - Clerk JWT flow

### Architecture Documentation
- [ ] **ADR-001 Monorepo** - Technology decisions rationale
- [ ] **Security architecture** - Auth, authorization, data flow
- [ ] **AI pipeline architecture** - Context assembly, retrieval, generation

### Operations Documentation
- [ ] **Deployment guide** - Step-by-step production deployment
- [ ] **Rollback procedure** - How to revert a bad deployment
- [ ] **Incident response** - Common failure modes and mitigations
- [ ] **Database migration guide** - Applying/reverting migrations safely

### User Documentation
- [ ] **README.md** - Quick start, prerequisites, architecture overview
- [ ] **SRS.md** - Product requirements (source of truth)
- [ ] **Phase status table** - Current development status

## 11. Testing

### Test Coverage
- [ ] **Security hardening tests** - 16 test cases covering auth, isolation, sanitization, headers, secrets
- [ ] **Production readiness tests** - DB URL normalization, CORS, lifespan, route hardening, pool config
- [ ] **Unit tests** - Core utilities (truncation, sanitization, retrieval ranking)
- [ ] **Integration tests** - API endpoints with mocked dependencies

### Test Execution
- [ ] **CI runs all tests** - pytest on every PR
- [ ] **Tests pass locally** - `pytest apps/api/tests -v`
- [ ] **No flaky tests** - Consistent pass/fail

## 12. Feature Flags & Simulated Functionality

### Feature Flags (Environment Variables)
- [ ] `ENABLE_WEB_SERIAL_SIMULATION=true` - Enables simulated ESP32 serial output
- [ ] `ENABLE_MOCK_AI_RESPONSES=false` - For development/testing without API costs
- [ ] `ENABLE_RAG_MOCK=false` - Mock document retrieval for testing

### Simulated Results Handling
- [ ] **Web Serial clearly labeled** - UI shows "Simulated" badge when using mock serial data
- [ ] **Mock AI responses labeled** - Development mode only, never in production
- [ ] **No simulated data in production** - Feature flags default to false

## 13. Rollback & Recovery

### Database
- [ ] **Migration rollback tested** - `alembic downgrade` works for each migration
- [ ] **Point-in-time recovery** - Neon/PostgreSQL PITR configured
- [ ] **Backup schedule** - Automated daily backups verified

### Application
- [ ] **Blue-green or rolling deploy** - Zero-downtime deployment strategy
- [ ] **Health checks before traffic** - Readiness probe must pass
- [ ] **Rollback < 5 minutes** - Previous version deployable quickly

## Sign-off

| Role | Name | Date | Signature |
|------|------|------|-----------|
| Security Review | | | |
| Backend Lead | | | |
| Frontend Lead | | | |
| DevOps/Platform | | | |
| Product Owner | | | |

---

**Last Updated:** 2025-11-29
**Version:** 1.0
**Status:** Draft - Ready for Review