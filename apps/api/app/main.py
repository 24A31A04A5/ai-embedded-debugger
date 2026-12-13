import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, Request, Response, status
from fastapi.exception_handlers import (
    http_exception_handler,
    request_validation_exception_handler,
)
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import (
    DEFAULT_LOCAL_CORS_ORIGINS,
    ClerkAuthConfigurationError,
    get_settings,
)
from app.core.correlation import RequestCorrelationMiddleware
from app.core.error_monitoring import get_error_tracker
from app.core.logging import get_request_id, setup_logging
from app.core.security import sanitize_secrets
from app.routers import (
    analytics,
    debug,
    documents,
    feedback,
    files,
    health,
    projects,
    readiness,
    sessions,
    verify,
)
from app.services.storage import StorageConfigurationError, StorageLimitError

API_VERSION = "0.1.0"

settings = get_settings()
setup_logging(settings.log_level)
is_production = settings.app_env.lower() == "production"


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Production startup and graceful shutdown lifecycle manager."""
    logger = logging.getLogger("app.lifecycle")
    current_settings = get_settings()
    is_prod = current_settings.app_env.lower() == "production"

    if is_prod:
        logger.info("Application starting in PRODUCTION mode.")
        if not current_settings.clerk_secret_key:
            logger.warning("CLERK_SECRET_KEY is not configured; authenticated endpoints will fail.")
        provider_keys = {
            "groq": current_settings.groq_api_key,
            "gemini": current_settings.gemini_api_key,
        }
        provider_key_names = {"groq": "GROQ_API_KEY", "gemini": "GEMINI_API_KEY"}
        required_providers = {current_settings.ai_provider}
        if current_settings.ai_fallback_provider:
            required_providers.add(current_settings.ai_fallback_provider)
        if current_settings.embedding_provider == "gemini":
            required_providers.add("gemini")
        for provider in sorted(required_providers):
            if not provider_keys[provider]:
                logger.warning(
                    "%s is not configured; its enabled AI or embedding features will fail.",
                    provider_key_names[provider],
                )
        if current_settings.cors_origins == DEFAULT_LOCAL_CORS_ORIGINS:
            logger.warning("CORS_ORIGINS is using development defaults in production.")
        try:
            parties = current_settings.resolve_clerk_authorized_parties()
            logger.info("Clerk authorized parties configured: %d origin(s).", len(parties or []))
        except ClerkAuthConfigurationError:
            logger.error(
                "No Clerk authorized parties for production; authenticated endpoints will "
                "return 503. Set CLERK_AUTHORIZED_PARTIES to the deployed frontend origin."
            )
        if current_settings.expose_error_details:
            logger.warning("EXPOSE_ERROR_DETAILS is enabled in production; details may leak.")
    else:
        logger.info("Application starting in %s mode.", current_settings.app_env)

    yield

    logger.info("Application shutting down: disposing database engine pool.")
    try:
        from app.core.database import engine

        engine.dispose()
    except Exception as exc:
        logger.warning("Error disposing database engine on shutdown: %s", exc)


app = FastAPI(
    title="AI Embedded Debugging Platform API",
    description="Backend API for embedded firmware debugging assistance.",
    version=API_VERSION,
    openapi_url="/openapi.json" if not is_production else None,
    docs_url="/docs" if not is_production else None,
    redoc_url="/redoc" if not is_production else None,
    lifespan=lifespan,
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Inject standard production security headers on all responses."""

    async def dispatch(self, request: Request, call_next: Any) -> Response:
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["X-XSS-Protection"] = "1; mode=block"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        return response


# Correlation middleware wraps the application to ensure all responses get X-Request-ID
app.add_middleware(RequestCorrelationMiddleware)
app.add_middleware(SecurityHeadersMiddleware)

# Configurable CORS
raw_origins = settings.cors_origins
if isinstance(raw_origins, list):
    allowed_origins = raw_origins
else:
    allowed_origins = [o.strip() for o in str(raw_origins).split(",") if o.strip()]

has_wildcard = "*" in allowed_origins
cors_allow_origins = ["*"] if has_wildcard else (allowed_origins or DEFAULT_LOCAL_CORS_ORIGINS)
cors_allow_credentials = not has_wildcard

app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_allow_origins,
    allow_credentials=cors_allow_credentials,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD"],
    allow_headers=["*"],
)


@app.exception_handler(StorageConfigurationError)
async def storage_configuration_exception_handler(
    request: Request, exc: StorageConfigurationError
) -> Response:
    """Fail closed with 503 when S3/object storage configuration is incomplete."""
    _ = exc
    req_id = getattr(request.state, "request_id", None) or get_request_id()
    current_settings = get_settings()
    header_name = getattr(current_settings, "request_id_header_name", "X-Request-ID")
    headers = {header_name: req_id} if req_id else {}
    return JSONResponse(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        content={
            "detail": "Object storage backend is not configured cleanly.",
            "request_id": req_id,
        },
        headers=headers,
    )


@app.exception_handler(StorageLimitError)
async def storage_limit_exception_handler(request: Request, exc: StorageLimitError) -> Response:
    """Reject writes that exceed the bounded storage caps with 413 and a clear reason."""
    req_id = getattr(request.state, "request_id", None) or get_request_id()
    header_name = getattr(get_settings(), "request_id_header_name", "X-Request-ID")
    headers = {header_name: req_id} if req_id else {}
    return JSONResponse(
        status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
        content={"detail": str(exc), "code": "storage_limit", "request_id": req_id},
        headers=headers,
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> Response:
    """Production-safe global exception handler preventing leakage of traces or credentials."""
    # Preserve standard HTTP status exceptions and validation responses
    if isinstance(exc, (HTTPException, StarletteHTTPException)):
        return await http_exception_handler(request, exc)
    if isinstance(exc, RequestValidationError):
        return await request_validation_exception_handler(request, exc)

    # Capture diagnostic information internally
    req_id = getattr(request.state, "request_id", None) or get_request_id()
    tracker = get_error_tracker()
    tracker.capture_exception(
        exc,
        context={
            "path": request.url.path,
            "method": request.method,
            "request_id": req_id,
        },
    )

    current_settings = get_settings()
    if current_settings.expose_error_details:
        detail_msg = sanitize_secrets(str(exc))
    else:
        detail_msg = "An unexpected error occurred. Please try again later."

    content = {
        "detail": detail_msg,
        "request_id": req_id,
    }
    header_name = getattr(current_settings, "request_id_header_name", "X-Request-ID")
    headers = {header_name: req_id} if req_id else {}

    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content=content,
        headers=headers,
    )


# Root probe endpoints for deployment orchestrators (Kubernetes liveness)
app.include_router(health.router)

# Versioned API endpoints
app.include_router(health.router, prefix="/v1")
app.include_router(readiness.router, prefix="/v1")
app.include_router(projects.router, prefix="/v1")
app.include_router(files.router, prefix="/v1")
app.include_router(documents.router, prefix="/v1")
app.include_router(debug.router, prefix="/v1")
app.include_router(sessions.router, prefix="/v1")
app.include_router(feedback.router, prefix="/v1")
app.include_router(analytics.router, prefix="/v1")
app.include_router(verify.router, prefix="/v1")
