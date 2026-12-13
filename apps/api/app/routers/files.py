from __future__ import annotations

import hashlib
import logging
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limiter import check_upload_rate_limit
from app.core.security import sanitize_filename
from app.models.project import Project
from app.models.project_file import ProjectFile
from app.models.user import User
from app.schemas.file import (
    ProjectFileContentResponse,
    ProjectFileResponse,
    ProjectFileUpdateRequest,
)
from app.services.storage import BaseStorageService, get_storage_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/projects", tags=["files"])

CODE_EXTENSIONS = {".c", ".cpp", ".h", ".hpp", ".cc", ".cxx", ".ino", ".py"}
LOG_EXTENSIONS = {".log", ".txt"}
ALLOWED_EXTENSIONS = CODE_EXTENSIONS | LOG_EXTENSIONS


def get_project_for_user(
    project_id: uuid.UUID | str,
    current_user: User,
    db: Session,
) -> Project:
    """Verify that a project exists and is owned by the current authenticated user."""
    try:
        proj_uuid = uuid.UUID(str(project_id))
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        ) from err

    project = (
        db.query(Project)
        .filter(Project.id == proj_uuid, Project.owner_id == current_user.id)
        .first()
    )
    if not project:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Project not found",
        )
    return project


def _discard_object(storage: BaseStorageService, storage_key: str) -> None:
    """Best-effort removal of an object whose metadata row was not (or is no longer) kept."""
    try:
        storage.delete_file(storage_key)
    except Exception:  # noqa: BLE001 - cleanup must never mask the original outcome
        logger.warning("Could not remove storage object during cleanup", exc_info=True)


@router.post(
    "/{project_id}/files/upload",
    response_model=ProjectFileResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(check_upload_rate_limit)],
)
async def upload_project_file(
    project_id: str,
    file: Annotated[UploadFile, File(...)],
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    file_type: Annotated[str | None, Form()] = None,
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> ProjectFileResponse:
    """Upload a C/C++ firmware or log file to a project."""
    project = get_project_for_user(project_id, current_user, db)
    settings = get_settings()

    # Enforce maximum files per project quota
    current_count = db.query(ProjectFile).filter(ProjectFile.project_id == project.id).count()
    if current_count >= settings.max_files_per_project:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Project has reached the maximum allowed limit of "
                f"{settings.max_files_per_project} files."
            ),
        )

    original_filename = file.filename or "uploaded_file"

    safe_filename = sanitize_filename(original_filename, default="uploaded_file")
    file_ext = Path(safe_filename).suffix.lower()

    if file_ext not in ALLOWED_EXTENSIONS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                f"Unsupported file extension '{file_ext}'. Allowed extensions: "
                f"{', '.join(sorted(ALLOWED_EXTENSIONS))}"
            ),
        )

    # Determine file type
    if not file_type:
        file_type = "code" if file_ext in CODE_EXTENSIONS else "log"
    elif file_type not in ("code", "log"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="file_type must be either 'code' or 'log'",
        )

    # Read and check size
    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    content = await file.read()
    if len(content) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded file is empty (0 bytes).",
        )
    if len(content) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB",
        )

    # Checksum & storage
    checksum = hashlib.sha256(content).hexdigest()
    file_id = uuid.uuid4()
    storage_key = f"projects/{project.id}/files/{file_id}_{safe_filename}"

    storage.upload_file(
        storage_key=storage_key,
        data=content,
        content_type=file.content_type or "application/octet-stream",
    )

    now = datetime.now(UTC)
    db_file = ProjectFile(
        id=file_id,
        project_id=project.id,
        filename=safe_filename,
        file_type=file_type,
        size_bytes=len(content),
        checksum=checksum,
        storage_key=storage_key,
        created_at=now,
        updated_at=now,
    )
    db.add(db_file)
    try:
        db.commit()
    except Exception:
        db.rollback()
        _discard_object(storage, storage_key)
        raise
    db.refresh(db_file)

    from app.schemas.analytics import AnalyticsEventType
    from app.services.analytics import AnalyticsService

    AnalyticsService.track_event(
        db,
        AnalyticsEventType.FILE_UPLOADED,
        user_id=current_user.id,
        project_id=project.id,
        metadata={
            "file_type": file_type,
            "size_bytes": len(content),
            "file_extension": Path(safe_filename).suffix.lower(),
        },
    )

    download_url = storage.get_download_url(storage_key)
    res = ProjectFileResponse.model_validate(db_file)
    res.download_url = download_url
    return res


@router.get("/{project_id}/files", response_model=list[ProjectFileResponse])
def list_project_files(
    project_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> list[ProjectFileResponse]:
    """List all uploaded files for a project."""
    project = get_project_for_user(project_id, current_user, db)

    files = (
        db.query(ProjectFile)
        .filter(ProjectFile.project_id == project.id)
        .order_by(ProjectFile.created_at.desc())
        .all()
    )

    results: list[ProjectFileResponse] = []
    for f in files:
        res = ProjectFileResponse.model_validate(f)
        res.download_url = storage.get_download_url(f.storage_key)
        results.append(res)

    return results


def _get_project_file_for_user(
    project_id: str,
    file_id: str,
    current_user: User,
    db: Session,
) -> tuple[Project, ProjectFile]:
    """Verify project ownership and resolve a project file record."""
    project = get_project_for_user(project_id, current_user, db)

    try:
        file_uuid = uuid.UUID(file_id)
    except ValueError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found",
        ) from err

    db_file = (
        db.query(ProjectFile)
        .filter(ProjectFile.id == file_uuid, ProjectFile.project_id == project.id)
        .first()
    )
    if not db_file:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File not found",
        )

    return project, db_file


@router.get("/{project_id}/files/{file_id}", response_model=ProjectFileContentResponse)
def get_project_file_content(
    project_id: str,
    file_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> ProjectFileContentResponse:
    """Retrieve metadata and decoded text content for a specific file."""
    _, db_file = _get_project_file_for_user(project_id, file_id, current_user, db)

    try:
        raw_bytes = storage.get_file(db_file.storage_key)
    except FileNotFoundError as err:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="File content not found in storage",
        ) from err

    text_content = raw_bytes.decode("utf-8", errors="replace")
    metadata_res = ProjectFileResponse.model_validate(db_file)
    metadata_res.download_url = storage.get_download_url(db_file.storage_key)

    return ProjectFileContentResponse(metadata=metadata_res, content=text_content)


@router.put(
    "/{project_id}/files/{file_id}",
    response_model=ProjectFileResponse,
    dependencies=[Depends(check_upload_rate_limit)],
)
def update_project_file(
    project_id: str,
    file_id: str,
    payload: ProjectFileUpdateRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> ProjectFileResponse:
    """Update an existing project file's contents (and optionally filename) in place."""
    project, db_file = _get_project_file_for_user(project_id, file_id, current_user, db)
    settings = get_settings()

    content_bytes = payload.content.encode("utf-8")
    if len(content_bytes) == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Updated file content cannot be empty.",
        )

    max_bytes = settings.max_upload_size_mb * 1024 * 1024
    if len(content_bytes) > max_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {settings.max_upload_size_mb} MB",
        )

    old_storage_key = db_file.storage_key
    new_filename = db_file.filename
    new_file_type = db_file.file_type
    new_storage_key = old_storage_key

    if payload.filename is not None and payload.filename.strip():
        safe_filename = sanitize_filename(payload.filename, default=db_file.filename)
        file_ext = Path(safe_filename).suffix.lower()
        if file_ext not in ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"Unsupported file extension '{file_ext}'. Allowed extensions: "
                    f"{', '.join(sorted(ALLOWED_EXTENSIONS))}"
                ),
            )
        new_filename = safe_filename
        new_file_type = "code" if file_ext in CODE_EXTENSIONS else "log"
        if safe_filename != db_file.filename:
            new_storage_key = f"projects/{project.id}/files/{db_file.id}_{safe_filename}"

    storage.upload_file(
        storage_key=new_storage_key,
        data=content_bytes,
        content_type="text/plain; charset=utf-8",
    )

    db_file.filename = new_filename
    db_file.file_type = new_file_type
    db_file.size_bytes = len(content_bytes)
    db_file.checksum = hashlib.sha256(content_bytes).hexdigest()
    db_file.storage_key = new_storage_key
    db_file.updated_at = datetime.now(UTC)
    try:
        db.commit()
    except Exception:
        db.rollback()
        # A rename wrote a new object; drop it so metadata keeps pointing at the old bytes.
        if new_storage_key != old_storage_key:
            _discard_object(storage, new_storage_key)
        raise
    db.refresh(db_file)
    # Only remove the old object once metadata durably points at the new one.
    if new_storage_key != old_storage_key:
        _discard_object(storage, old_storage_key)

    res = ProjectFileResponse.model_validate(db_file)
    res.download_url = storage.get_download_url(new_storage_key)
    return res


@router.delete("/{project_id}/files/{file_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_project_file(
    project_id: str,
    file_id: str,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> Response:
    """Delete a file from both object storage and the database."""
    _, db_file = _get_project_file_for_user(project_id, file_id, current_user, db)

    storage.delete_file(db_file.storage_key)
    db.delete(db_file)
    db.commit()

    return Response(status_code=status.HTTP_204_NO_CONTENT)
