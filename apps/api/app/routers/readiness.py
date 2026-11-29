"""Readiness and liveness probe endpoints for production deployment."""

from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.core.config import get_settings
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

        if not settings.gemini_api_key:
            checks["gemini_api_key"] = "missing"
            all_healthy = False
        else:
            checks["gemini_api_key"] = "configured"

        if settings.cors_origins == ["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000", "http://127.0.0.1:3001"]:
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