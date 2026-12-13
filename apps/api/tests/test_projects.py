from __future__ import annotations

import uuid
from unittest.mock import MagicMock

from fastapi.testclient import TestClient

from app.core.auth import get_current_user
from app.core.database import get_db
from app.main import app
from app.models.document import Document
from app.models.project import Project
from app.models.project_file import ProjectFile
from app.models.user import User
from app.services.storage import BaseStorageService, get_storage_service


class RecordingStorageService(BaseStorageService):
    def __init__(self) -> None:
        self.deleted_keys: list[str] = []

    def upload_file(
        self, storage_key: str, data: bytes, content_type: str = "application/octet-stream"
    ) -> None:
        _ = (storage_key, data, content_type)

    def get_file(self, storage_key: str) -> bytes:
        raise FileNotFoundError(storage_key)

    def delete_file(self, storage_key: str) -> None:
        self.deleted_keys.append(storage_key)

    def get_download_url(self, storage_key: str, expires_in: int = 3600) -> str | None:
        _ = (storage_key, expires_in)
        return None


def _make_user(user_id: uuid.UUID | None = None) -> User:
    return User(
        id=user_id or uuid.uuid4(),
        email="owner@example.com",
        clerk_id="user_owner",
        auth_provider="clerk",
        plan="free",
    )


def test_delete_project_requires_authentication() -> None:
    app.dependency_overrides.clear()
    client = TestClient(app)
    res = client.delete(f"/v1/projects/{uuid.uuid4()}")
    assert res.status_code in (401, 403)


def test_delete_project_rejects_unowned_or_missing_project() -> None:
    owner = _make_user()
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = None
    storage = RecordingStorageService()

    app.dependency_overrides[get_current_user] = lambda: owner
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_storage_service] = lambda: storage

    client = TestClient(app)
    try:
        res = client.delete(f"/v1/projects/{uuid.uuid4()}")
        assert res.status_code == 404
        assert not mock_db.delete.called
        assert storage.deleted_keys == []
    finally:
        app.dependency_overrides.clear()


def test_delete_project_cascades_db_and_cleans_project_storage() -> None:
    owner = _make_user()
    project_id = uuid.uuid4()
    fake_project = Project(
        id=project_id,
        owner_id=owner.id,
        name="Disposable Project",
        status="active",
    )
    fake_project.files = [
        ProjectFile(
            id=uuid.uuid4(),
            project_id=project_id,
            filename="a_main.ino",
            file_type="code",
            size_bytes=12,
            checksum="abc",
            storage_key=f"projects/{project_id}/files/a_main.ino",
        )
    ]
    fake_project.documents = [
        Document(
            id=uuid.uuid4(),
            project_id=project_id,
            filename="manual.pdf",
            size_bytes=1024,
            checksum="def",
            storage_key=f"projects/{project_id}/docs/manual.pdf",
            extraction_status="ready",
        )
    ]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = fake_project
    storage = RecordingStorageService()

    app.dependency_overrides[get_current_user] = lambda: owner
    app.dependency_overrides[get_db] = lambda: mock_db
    app.dependency_overrides[get_storage_service] = lambda: storage

    client = TestClient(app)
    try:
        res = client.delete(f"/v1/projects/{project_id}")
        assert res.status_code == 204
        mock_db.delete.assert_called_once_with(fake_project)
        mock_db.commit.assert_called_once()
        assert storage.deleted_keys == [
            f"projects/{project_id}/files/a_main.ino",
            f"projects/{project_id}/docs/manual.pdf",
        ]
    finally:
        app.dependency_overrides.clear()
