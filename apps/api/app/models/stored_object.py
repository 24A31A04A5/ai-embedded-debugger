from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, LargeBinary, String, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class StoredObject(Base):
    """Bytes of one stored file when STORAGE_BACKEND=postgres (bounded zero-cost fallback).

    Rows are keyed by the same storage_key the S3 and local backends use, so file metadata
    and API routes are unchanged. project_id is parsed from keys shaped
    ``projects/<uuid>/...`` and cascades, so deleting a project also removes its bytes.
    """

    __tablename__ = "stored_objects"
    __table_args__ = (CheckConstraint("size_bytes >= 0", name="ck_stored_objects_size_nonneg"),)

    storage_key: Mapped[str] = mapped_column(String(512), primary_key=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("projects.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    data: Mapped[bytes] = mapped_column(LargeBinary, nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    content_type: Mapped[str] = mapped_column(String(255), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(UTC),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
