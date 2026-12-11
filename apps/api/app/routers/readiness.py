"""Readiness and liveness probe endpoints for production deployment."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import DEFAULT_LOCAL_CORS_ORIGINS, get_settings
from app.core.database import get_db

router = APIRouter(prefix="/v1", tags=["readiness"])


@router.get("/health/liveness")
async def liveness() -> dict[str, str]:
    """Liveness probe - returns 200 if the application process is alive."""
    return {"status": "alive"}


@router.get("/ready")
async def readiness(
    db: Annotated[Session, Depends(get_db)],
) -> dict[str, str | dict[str, str]]:
    """Readiness probe - returns 200 if the application is ready to serve traffic.

    Checks:
    - Database connectivity
    - Required configuration (in production)

    Returns 503 if any check fails.
    """
    settings = get_settings()
    checks: dict[str, str] = {}
    all_healthy = True

    # Database connectivity check
    try:
        db.execute(text("SELECT 1"))
        checks["database"] = "healthy"
    except Exception as e:
        checks["database"] = f"unhealthy: {type(e).__name__}"
        all_healthy = False

    # Configuration checks (only in production)
    if settings.app_env.lower() == "production":
        if not settings.clerk_secret_key:
            checks["clerk_secret_key"] = "missing"
            all_healthy = False
        else:
            checks["clerk_secret_key"] = "configured"

        provider_keys = {
            "groq": settings.groq_api_key,
            "gemini": settings.gemini_api_key,
        }
        required_providers = {settings.ai_provider}
        if settings.ai_fallback_provider:
            required_providers.add(settings.ai_fallback_provider)
        if settings.embedding_provider == "gemini":
            required_providers.add("gemini")
        for provider in sorted(required_providers):
            check_name = f"{provider}_api_key"
            if provider_keys[provider]:
                checks[check_name] = "configured"
            else:
                checks[check_name] = "missing"
                all_healthy = False

        if settings.cors_origins == DEFAULT_LOCAL_CORS_ORIGINS:
            checks["cors_origins"] = "using_development_defaults"
            # Don't fail on this, just warn
        else:
            checks["cors_origins"] = "configured"

    if not all_healthy:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"status": "not_ready", "checks": checks},
        )

    return {"status": "ready", "checks": checks}
