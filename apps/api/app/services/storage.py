from __future__ import annotations

import hashlib
import os
import re
import uuid
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import boto3
from botocore.config import Config as BotoConfig
from botocore.exceptions import ClientError

from app.core.config import REPO_ROOT, get_settings

# Advisory-lock key that serialises writes to the PostgreSQL storage backend so the global
# byte quota can be checked and enforced atomically across concurrent uploads.
_PG_STORAGE_LOCK_KEY = 7311420011
_PROJECT_KEY_RE = re.compile(r"^projects/([0-9a-fA-F-]{36})/")


class StorageLimitError(ValueError):
    """Raised when a write would exceed the configured storage size limits."""


class BaseStorageService(ABC):
    """Abstract interface for object storage."""

    @abstractmethod
    def upload_file(
        self, storage_key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> None:
        """Upload raw binary data to storage at storage_key."""
        ...

    @abstractmethod
    def get_file(self, storage_key: str) -> bytes:
        """Retrieve raw binary data from storage at storage_key."""
        ...

    @abstractmethod
    def delete_file(self, storage_key: str) -> None:
        """Delete file at storage_key from storage."""
        ...

    @abstractmethod
    def get_download_url(self, storage_key: str, expires_in: int = 3600) -> str | None:
        """Generate a presigned or direct download URL for the file."""
        ...


class LocalStorageService(BaseStorageService):
    """Local filesystem implementation of storage for development/testing."""

    def __init__(self, base_dir: str | Path | None = None) -> None:
        settings = get_settings()
        if base_dir is None:
            self.base_dir = REPO_ROOT / settings.local_storage_path
        elif isinstance(base_dir, str):
            self.base_dir = Path(base_dir)
        else:
            self.base_dir = base_dir
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _get_path(self, storage_key: str) -> Path:
        # Sanitize and resolve path safely
        safe_key = os.path.normpath(storage_key).lstrip("/\\")
        base_resolved = self.base_dir.resolve()
        target_path = (self.base_dir / safe_key).resolve()

        # Enforce that target_path is strictly inside base_resolved and not the root itself
        try:
            target_path.relative_to(base_resolved)
        except ValueError as err:
            raise ValueError(f"Invalid storage key path traversal: {storage_key}") from err

        if target_path == base_resolved:
            raise ValueError(f"Invalid storage key path traversal: {storage_key}")

        return target_path

    def upload_file(
        self, storage_key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> None:
        file_path = self._get_path(storage_key)
        file_path.parent.mkdir(parents=True, exist_ok=True)
        file_path.write_bytes(data)

    def get_file(self, storage_key: str) -> bytes:
        file_path = self._get_path(storage_key)
        if not file_path.exists():
            raise FileNotFoundError(f"File not found in storage: {storage_key}")
        return file_path.read_bytes()

    def delete_file(self, storage_key: str) -> None:
        file_path = self._get_path(storage_key)
        if file_path.exists():
            file_path.unlink()

    def get_download_url(self, storage_key: str, expires_in: int = 3600) -> str | None:
        # In local storage mode, files are served directly via API stream/content endpoint
        return None


class S3StorageService(BaseStorageService):
    """AWS S3 or MinIO S3-compatible object storage service."""

    def __init__(self) -> None:
        settings = get_settings()
        self.bucket_name = settings.s3_bucket_name
        client_kwargs: dict[str, Any] = {
            "service_name": "s3",
            "region_name": settings.s3_region or "us-east-1",
        }
        if settings.s3_endpoint_url:
            client_kwargs["endpoint_url"] = settings.s3_endpoint_url
        if settings.s3_access_key_id and settings.s3_secret_access_key:
            client_kwargs["aws_access_key_id"] = settings.s3_access_key_id
            client_kwargs["aws_secret_access_key"] = settings.s3_secret_access_key

        client_kwargs["config"] = BotoConfig(
            signature_version="s3v4",
            s3={"addressing_style": settings.s3_addressing_style},
            retries={"max_attempts": 3, "mode": "standard"},
        )

        self.s3_client = boto3.client(**client_kwargs)

    def upload_file(
        self, storage_key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> None:
        self.s3_client.put_object(
            Bucket=self.bucket_name,
            Key=storage_key,
            Body=data,
            ContentType=content_type,
        )

    def get_file(self, storage_key: str) -> bytes:
        try:
            response = self.s3_client.get_object(Bucket=self.bucket_name, Key=storage_key)
            return response["Body"].read()  # type: ignore[no-any-return]
        except ClientError as e:
            if e.response.get("Error", {}).get("Code") == "NoSuchKey":
                raise FileNotFoundError(f"File not found in S3: {storage_key}") from e
            raise

    def delete_file(self, storage_key: str) -> None:
        try:
            self.s3_client.delete_object(Bucket=self.bucket_name, Key=storage_key)
        except ClientError:
            pass

    def get_download_url(self, storage_key: str, expires_in: int = 3600) -> str | None:
        try:
            url = self.s3_client.generate_presigned_url(
                "get_object",
                Params={"Bucket": self.bucket_name, "Key": storage_key},
                ExpiresIn=expires_in,
            )
            return str(url)
        except ClientError:
            return None


class PostgresStorageService(BaseStorageService):
    """Bounded zero-cost storage that keeps file bytes in PostgreSQL (``stored_objects``).

    Intended for small source and log files on free database tiers. Each object is capped at
    ``postgres_storage_max_object_mb`` and the whole table at ``postgres_storage_max_total_mb``.
    Writes are a single upsert inside a transaction that holds an advisory lock while the quota
    is checked, so a write is either fully stored or not stored at all. Bytes survive process
    restarts and redeploys because they live in the database, not on the instance disk.
    """

    def __init__(self) -> None:
        settings = get_settings()
        self.max_object_bytes = int(settings.postgres_storage_max_object_mb * 1024 * 1024)
        self.max_total_bytes = int(settings.postgres_storage_max_total_mb * 1024 * 1024)

    @staticmethod
    def _validate_key(storage_key: str) -> str:
        key = storage_key.strip()
        if not key or len(key) > 512 or key.startswith("/") or ".." in key.split("/"):
            raise ValueError(f"Invalid storage key: {storage_key!r}")
        return key

    @staticmethod
    def _project_id(storage_key: str) -> uuid.UUID | None:
        match = _PROJECT_KEY_RE.match(storage_key)
        if not match:
            return None
        try:
            return uuid.UUID(match.group(1))
        except ValueError:
            return None

    def upload_file(
        self, storage_key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> None:
        from sqlalchemy import func, select, text
        from sqlalchemy.dialects.postgresql import insert

        from app.core.database import get_session_factory
        from app.models.stored_object import StoredObject

        key = self._validate_key(storage_key)
        size = len(data)
        if size > self.max_object_bytes:
            raise StorageLimitError(
                f"File is {size} bytes; this deployment stores at most "
                f"{self.max_object_bytes} bytes per file."
            )
        digest = hashlib.sha256(data).hexdigest()
        with get_session_factory()() as session, session.begin():
            session.execute(text("SELECT pg_advisory_xact_lock(:k)"), {"k": _PG_STORAGE_LOCK_KEY})
            used = session.execute(
                select(func.coalesce(func.sum(StoredObject.size_bytes), 0)).where(
                    StoredObject.storage_key != key
                )
            ).scalar_one()
            if int(used) + size > self.max_total_bytes:
                raise StorageLimitError(
                    "Storage is full for this deployment. Delete unused files and try again."
                )
            stmt = insert(StoredObject).values(
                storage_key=key,
                project_id=self._project_id(key),
                data=data,
                size_bytes=size,
                sha256=digest,
                content_type=(content_type or "application/octet-stream")[:255],
            )
            stmt = stmt.on_conflict_do_update(
                index_elements=[StoredObject.storage_key],
                set_={
                    "data": stmt.excluded.data,
                    "size_bytes": stmt.excluded.size_bytes,
                    "sha256": stmt.excluded.sha256,
                    "content_type": stmt.excluded.content_type,
                    "updated_at": func.now(),
                },
            )
            session.execute(stmt)

    def get_file(self, storage_key: str) -> bytes:
        from sqlalchemy import select

        from app.core.database import get_session_factory
        from app.models.stored_object import StoredObject

        key = self._validate_key(storage_key)
        with get_session_factory()() as session:
            row = session.execute(
                select(StoredObject.data, StoredObject.sha256).where(
                    StoredObject.storage_key == key
                )
            ).first()
        if row is None:
            raise FileNotFoundError(f"File not found in storage: {storage_key}")
        data = bytes(row.data)
        if hashlib.sha256(data).hexdigest() != row.sha256:
            raise OSError(f"Stored object failed integrity check: {storage_key}")
        return data

    def delete_file(self, storage_key: str) -> None:
        from sqlalchemy import delete

        from app.core.database import get_session_factory
        from app.models.stored_object import StoredObject

        key = self._validate_key(storage_key)
        with get_session_factory()() as session, session.begin():
            session.execute(delete(StoredObject).where(StoredObject.storage_key == key))

    def get_download_url(self, storage_key: str, expires_in: int = 3600) -> str | None:
        # Served through the authenticated API content endpoints, as with local storage.
        return None

    def delete_orphans(self, live_keys: set[str]) -> int:
        """Delete stored objects whose keys are not referenced by any file/document row."""
        from sqlalchemy import delete, select

        from app.core.database import get_session_factory
        from app.models.stored_object import StoredObject

        with get_session_factory()() as session, session.begin():
            keys = set(session.execute(select(StoredObject.storage_key)).scalars())
            stale = sorted(keys - live_keys)
            if stale:
                session.execute(delete(StoredObject).where(StoredObject.storage_key.in_(stale)))
            return len(stale)


class StorageConfigurationError(RuntimeError):
    """Raised when object storage configuration is incomplete or invalid."""


def get_storage_service() -> BaseStorageService:
    """Factory function returning the configured storage backend service."""
    settings = get_settings()
    backend = settings.storage_backend.strip().lower()
    if backend == "s3":
        if (
            not settings.s3_access_key_id.strip()
            or not settings.s3_secret_access_key.strip()
            or not settings.s3_bucket_name.strip()
        ):
            raise StorageConfigurationError(
                "STORAGE_BACKEND=s3 requires S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, and "
                "S3_BUCKET_NAME; refusing to fall back to local storage."
            )
        return S3StorageService()
    if backend == "local":
        if settings.is_production and not settings.allow_ephemeral_local_storage:
            raise StorageConfigurationError(
                "STORAGE_BACKEND=local is refused in production because files on the instance "
                "disk are lost on restart. Use STORAGE_BACKEND=postgres or s3."
            )
        return LocalStorageService()
    if backend == "postgres":
        return PostgresStorageService()
    raise StorageConfigurationError(
        f"Unsupported STORAGE_BACKEND '{settings.storage_backend}'. "
        "Expected 'local', 's3' or 'postgres'."
    )
