import logging
import uuid
from typing import Annotated, Any

from clerk_backend_api import Clerk
from clerk_backend_api.security.types import AuthenticateRequestOptions
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import func, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import ClerkAuthConfigurationError, get_settings
from app.core.database import get_db
from app.core.security import sanitize_secrets
from app.models.user import User

logger = logging.getLogger(__name__)


class FastApiRequestAdapter:
    """Adapts a FastAPI request to the interface expected by Clerk's authenticate_request."""

    def __init__(self, request: Request):
        self.headers = request.headers
        self.url = str(request.url)
        self.method = request.method


def get_clerk_client() -> Clerk:
    settings = get_settings()
    if not settings.clerk_secret_key:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Clerk secret key is not configured.",
        )
    return Clerk(bearer_auth=settings.clerk_secret_key)


def verify_clerk_token(
    request: Request,
    clerk: Annotated[Clerk, Depends(get_clerk_client)],
) -> dict[str, Any]:
    """Verify the Clerk JWT and return the payload."""
    try:
        authorized_parties = get_settings().resolve_clerk_authorized_parties()
    except ClerkAuthConfigurationError as e:
        logger.error("Clerk auth misconfigured: %s", e)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Authentication is not configured.",
        ) from e
    try:
        request_state = clerk.authenticate_request(
            FastApiRequestAdapter(request),
            AuthenticateRequestOptions(authorized_parties=authorized_parties),
        )
        if not request_state.is_signed_in:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Not authenticated",
            )
        if not request_state.payload:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Empty token payload",
            )
        return request_state.payload
    except HTTPException:
        raise
    except Exception as e:
        logger.warning("Clerk token verification failed: %s", sanitize_secrets(str(e)))
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid authentication credentials",
        ) from e


def get_current_user(
    payload: Annotated[dict[str, Any], Depends(verify_clerk_token)],
    db: Annotated[Session, Depends(get_db)],
) -> User:
    """Retrieve or create the User from the database based on the Clerk token."""
    clerk_id = payload.get("sub")
    if not clerk_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid token payload: missing sub",
        )

    user = db.query(User).filter(User.clerk_id == clerk_id).first()
    if user:
        return user

    email = payload.get("email") or f"{clerk_id}@placeholder.clerk.com"
    return provision_user(db, clerk_id=clerk_id, email=email)


# Arbitrary constant key for the transaction-scoped advisory lock that serializes first-time
# user provisioning, so concurrent sign-ups cannot exceed the registered-user cap.
USER_PROVISION_LOCK_KEY = 7_311_420_010


def user_limit_reached_detail(limit: int) -> dict[str, Any]:
    return {
        "code": "user_limit_reached",
        "message": (
            f"EmbedIQ is limited to {limit} users and all spots are taken. "
            "Existing members can still sign in. Please contact the project owner for access."
        ),
        "retryable": False,
    }


def provision_user(db: Session, *, clerk_id: str, email: str) -> User:
    """Create the User row for a first-time sign-in, enforcing the registered-user cap.

    On PostgreSQL a transaction-scoped advisory lock serializes provisioning, so the count
    check and the insert are atomic with respect to other first-time sign-ins. A user who
    already has a row is returned without counting, so repeat logins, extra sessions and
    extra devices never consume a slot.
    """
    limit = get_settings().max_registered_users
    try:
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": USER_PROVISION_LOCK_KEY})

        existing = db.query(User).filter(User.clerk_id == clerk_id).first()
        if existing:
            db.commit()
            return existing

        registered = int(db.query(func.count(User.id)).scalar() or 0)
        if registered >= limit:
            db.rollback()
            logger.warning("Rejected new user sign-up: registered-user cap %d reached", limit)
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=user_limit_reached_detail(limit),
            )

        user = User(
            id=uuid.uuid4(),
            clerk_id=clerk_id,
            email=email,
            auth_provider="clerk",
            plan="free",
        )
        db.add(user)
        db.commit()
        db.refresh(user)
        return user
    except IntegrityError:
        db.rollback()
        existing = db.query(User).filter(User.clerk_id == clerk_id).first()
        if existing:
            return existing
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This account conflicts with an existing EmbedIQ user.",
        ) from None
