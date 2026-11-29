from typing import Literal

from fastapi import APIRouter, Response, status
from pydantic import BaseModel, Field

from app.core.database import probe_database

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
    checks: dict[str, dict]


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
def readiness_check():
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