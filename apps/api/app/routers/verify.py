from __future__ import annotations

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limiter import RateLimitChecker
from app.models.user import User
from app.routers.files import get_project_for_user
from app.schemas.verify import (
    VerifyCapabilitiesResponse,
    VerifyCompileRequest,
    VerifyCompileResponse,
)
from app.services.compiler import (
    CompilerBusyError,
    UnsafeSourceError,
    get_verify_capabilities,
    verify_source_code,
)

router = APIRouter(tags=["verify"])

check_verify_rate_limit = RateLimitChecker(
    bucket="verify",
    get_limit=lambda: get_settings().rate_limit_upload_requests_per_minute,
    window_seconds=60,
)


@router.get("/verify/capabilities", response_model=VerifyCapabilitiesResponse)
def read_verify_capabilities(
    current_user: Annotated[User, Depends(get_current_user)],
) -> VerifyCapabilitiesResponse:
    """Return installed compiler toolchain and board verification capabilities."""
    _ = current_user
    return get_verify_capabilities()


@router.post(
    "/projects/{project_id}/verify",
    response_model=VerifyCompileResponse,
    dependencies=[Depends(check_verify_rate_limit)],
)
def verify_project_source(
    project_id: str,
    payload: VerifyCompileRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
) -> VerifyCompileResponse:
    """Run real compiler verification for the project's active source code."""
    get_project_for_user(project_id, current_user, db)
    try:
        return verify_source_code(payload)
    except UnsafeSourceError as err:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(err),
        ) from err
    except CompilerBusyError as err:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=str(err),
        ) from err
