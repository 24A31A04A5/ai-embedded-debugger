from typing import Any, Literal

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.database import probe_database
from app.services.compiler import is_verify_enabled_for_environment

router = APIRouter(tags=["health"])


class DatabaseCheck(BaseModel):
    """Database connectivity probe result."""

    status: Literal["ok", "error"]
    reachable: bool


class HealthResponse(BaseModel):
    """Structured health check response."""

    status: Literal["ok", "degraded"]
    service: str = Field(default="ai-embedded-debugger-api")
    version: str = Field(default="0.1.0")
    checks: dict[str, DatabaseCheck]


class ReadinessResponse(BaseModel):
    """Readiness probe response for Kubernetes."""

    status: Literal["ready", "unready"]
    checks: dict[str, dict[str, Any]]


@router.get("/health", response_model=HealthResponse)
def health_check() -> HealthResponse:
    """Return API health status and database connectivity probe."""
    database_reachable = probe_database()
    database_check = DatabaseCheck(
        status="ok" if database_reachable else "error",
        reachable=database_reachable,
    )

    return HealthResponse(
        status="ok" if database_reachable else "degraded",
        checks={"database": database_check},
    )


@router.get("/ready", response_model=ReadinessResponse)
def readiness_check() -> Response | ReadinessResponse:
    """Readiness probe - returns 200 if the application is ready to serve traffic.

    Checks:
    - Database connectivity

    Returns 503 if any check fails. This endpoint is designed for Kubernetes
    readiness probes and should not expose internal details on failure.
    """
    database_reachable = probe_database()
    database_check = DatabaseCheck(
        status="ok" if database_reachable else "error",
        reachable=database_reachable,
    )

    if not database_reachable:
        # Return 503 with error status directly to avoid HTTPException wrapping
        return Response(
            content=ReadinessResponse(
                status="unready",
                checks={"database": database_check.model_dump()},
            ).model_dump_json(),
            media_type="application/json",
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        )

    return ReadinessResponse(
        status="ready",
        checks={"database": database_check.model_dump()},
    )


class SystemStatusResponse(BaseModel):
    """Non-sensitive runtime configuration and health status for the dashboard."""

    api_status: Literal["ok", "degraded"]
    version: str = Field(default="0.1.0")
    database_reachable: bool
    ai_provider: str
    ai_model: str
    ai_configured: bool
    ai_fallback_provider: str | None = None
    ai_fallback_configured: bool = False
    rag_backend: str
    storage_backend: str
    compiler_verify_enabled: bool
    compiler_verify_mode: str


@router.get("/system/status", response_model=SystemStatusResponse)
def get_system_status() -> SystemStatusResponse:
    """Return actual configured AI, storage, RAG, compiler, and database capability status."""
    settings = get_settings()
    database_reachable = probe_database()
    provider = settings.ai_provider
    model = settings.groq_model if provider == "groq" else settings.gemini_model
    has_primary_key = bool(
        settings.groq_api_key.strip() if provider == "groq" else settings.gemini_api_key.strip()
    )
    fallback = settings.ai_fallback_provider
    has_fallback_key = bool(
        fallback
        and fallback != provider
        and (
            settings.groq_api_key.strip() if fallback == "groq" else settings.gemini_api_key.strip()
        )
    )
    ai_configured = has_primary_key or settings.enable_mock_ai_responses
    verify_enabled, _ = is_verify_enabled_for_environment()

    return SystemStatusResponse(
        api_status="ok" if database_reachable else "degraded",
        database_reachable=database_reachable,
        ai_provider=provider,
        ai_model=model,
        ai_configured=ai_configured,
        ai_fallback_provider=fallback,
        ai_fallback_configured=has_fallback_key,
        rag_backend="PostgreSQL Hybrid (BM25 + pgvector)",
        storage_backend=settings.storage_backend,
        compiler_verify_enabled=verify_enabled,
        compiler_verify_mode=("local_toolchain" if verify_enabled else "disabled_in_production"),
    )
