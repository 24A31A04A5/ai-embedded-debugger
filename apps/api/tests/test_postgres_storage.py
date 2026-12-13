"""Bounded PostgreSQL storage backend (STORAGE_BACKEND=postgres).

Unit tests run everywhere. The database tests need a disposable PostgreSQL database in
STORAGE_TEST_DATABASE_URL (or USER_LIMIT_TEST_DATABASE_URL); each run works in its own temporary
schema, which is dropped afterwards.
"""

from __future__ import annotations

import hashlib
import os
import threading
import uuid
from collections.abc import Generator

import pytest
from sqlalchemy import create_engine, func, select, text, update
from sqlalchemy.orm import Session, sessionmaker

from app.core import database
from app.core.config import get_settings
from app.models.project import Project
from app.models.stored_object import StoredObject
from app.models.user import User
from app.services import storage as storage_module
from app.services.storage import (
    PostgresStorageService,
    StorageConfigurationError,
    StorageLimitError,
    get_storage_service,
)

PG_URL: str = (
    os.getenv("STORAGE_TEST_DATABASE_URL") or os.getenv("USER_LIMIT_TEST_DATABASE_URL") or ""
)


def test_factory_selects_postgres_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STORAGE_BACKEND", "postgres")
    get_settings.cache_clear()
    try:
        assert isinstance(get_storage_service(), PostgresStorageService)
    finally:
        get_settings.cache_clear()


def test_factory_rejects_unknown_backend(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("STORAGE_BACKEND", "floppy")
    get_settings.cache_clear()
    try:
        with pytest.raises(StorageConfigurationError):
            get_storage_service()
    finally:
        get_settings.cache_clear()


def test_local_storage_refused_in_production(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("APP_ENV", "production")
    monkeypatch.setenv("STORAGE_BACKEND", "local")
    monkeypatch.setenv("CLERK_AUTHORIZED_PARTIES", "https://app.example.com")
    get_settings.cache_clear()
    try:
        with pytest.raises(StorageConfigurationError):
            get_storage_service()
        monkeypatch.setenv("ALLOW_EPHEMERAL_LOCAL_STORAGE", "true")
        get_settings.cache_clear()
        assert get_storage_service().__class__.__name__ == "LocalStorageService"
    finally:
        get_settings.cache_clear()


def test_default_limits_are_small(monkeypatch: pytest.MonkeyPatch) -> None:
    get_settings.cache_clear()
    svc = PostgresStorageService()
    assert svc.max_object_bytes == 1024 * 1024
    assert svc.max_total_bytes == 150 * 1024 * 1024


@pytest.mark.parametrize("key", ["", "/abs/key", "projects/../x", "a/../../b", "x" * 513])
def test_invalid_keys_rejected(key: str) -> None:
    with pytest.raises(ValueError):
        PostgresStorageService._validate_key(key)


def test_oversized_object_rejected_before_db(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("POSTGRES_STORAGE_MAX_OBJECT_MB", "0.001")
    get_settings.cache_clear()
    try:
        svc = PostgresStorageService()

        def _no_db() -> None:
            raise AssertionError("database must not be touched for an oversized object")

        monkeypatch.setattr(database, "get_session_factory", _no_db)
        with pytest.raises(StorageLimitError):
            svc.upload_file("projects/x/files/big.c", b"a" * 2048)
    finally:
        get_settings.cache_clear()


def test_project_id_parsed_from_key() -> None:
    pid = uuid.uuid4()
    assert PostgresStorageService._project_id(f"projects/{pid}/files/a.c") == pid
    assert PostgresStorageService._project_id("misc/a.c") is None


pg_only = pytest.mark.skipif(
    not PG_URL, reason="STORAGE_TEST_DATABASE_URL not set (disposable PostgreSQL needed)"
)


@pytest.fixture
def pg_factory(monkeypatch: pytest.MonkeyPatch) -> Generator[sessionmaker[Session], None, None]:
    schema = f"objstore_test_{uuid.uuid4().hex[:12]}"
    admin = create_engine(PG_URL)
    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(
        PG_URL, pool_size=20, max_overflow=5, connect_args={"options": f"-csearch_path={schema}"}
    )
    for table in (User.__table__, Project.__table__, StoredObject.__table__):
        table.create(engine)  # type: ignore[attr-defined]
    factory = sessionmaker(bind=engine, autoflush=False)
    monkeypatch.setattr(database, "get_session_factory", lambda: factory)
    get_settings.cache_clear()
    try:
        yield factory
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()
        get_settings.cache_clear()


def _make_project(factory: sessionmaker[Session]) -> uuid.UUID:
    with factory() as db:
        user = User(email=f"{uuid.uuid4().hex}@example.com", clerk_id=f"user_{uuid.uuid4().hex}")
        db.add(user)
        db.flush()
        project = Project(name="Disposable", owner_id=user.id)
        db.add(project)
        db.commit()
        return project.id


def _row_count(factory: sessionmaker[Session]) -> int:
    with factory() as db:
        return int(db.execute(select(func.count()).select_from(StoredObject)).scalar_one())


@pg_only
def test_roundtrip_integrity_and_overwrite(pg_factory: sessionmaker[Session]) -> None:
    pid = _make_project(pg_factory)
    key = f"projects/{pid}/files/{uuid.uuid4()}_blink.ino"
    data = os.urandom(4096)
    svc = PostgresStorageService()
    svc.upload_file(key, data, "text/plain")
    got = svc.get_file(key)
    assert hashlib.sha256(got).hexdigest() == hashlib.sha256(data).hexdigest()
    assert svc.get_download_url(key) is None

    svc.upload_file(key, b"void setup(){}\n", "text/plain")
    assert svc.get_file(key) == b"void setup(){}\n"
    assert _row_count(pg_factory) == 1
    with pg_factory() as db:
        row = db.get(StoredObject, key)
        assert row is not None and row.project_id == pid and row.size_bytes == 15


@pg_only
def test_fresh_engine_reads_same_bytes(pg_factory: sessionmaker[Session]) -> None:
    """Bytes live in the database, so a new process (new engine and pool) sees them."""
    key = "misc/persist.log"
    PostgresStorageService().upload_file(key, b"persisted\n")
    with pg_factory() as db:
        schema = db.execute(text("SELECT current_schema()")).scalar_one()
    fresh = create_engine(PG_URL, connect_args={"options": f"-csearch_path={schema}"})
    try:
        with fresh.connect() as conn:
            data = conn.execute(
                text("SELECT data FROM stored_objects WHERE storage_key = :k"), {"k": key}
            ).scalar_one()
        assert bytes(data) == b"persisted\n"
    finally:
        fresh.dispose()


@pg_only
def test_missing_and_delete(pg_factory: sessionmaker[Session]) -> None:
    svc = PostgresStorageService()
    with pytest.raises(FileNotFoundError):
        svc.get_file("misc/none.c")
    svc.upload_file("misc/a.c", b"int a;")
    svc.delete_file("misc/a.c")
    svc.delete_file("misc/a.c")  # idempotent
    with pytest.raises(FileNotFoundError):
        svc.get_file("misc/a.c")


@pg_only
def test_tampered_bytes_fail_integrity(pg_factory: sessionmaker[Session]) -> None:
    svc = PostgresStorageService()
    svc.upload_file("misc/t.c", b"original")
    with pg_factory() as db, db.begin():
        db.execute(
            update(StoredObject).where(StoredObject.storage_key == "misc/t.c").values(data=b"evil")
        )
    with pytest.raises(OSError):
        svc.get_file("misc/t.c")


@pg_only
def test_project_delete_cascades_bytes(pg_factory: sessionmaker[Session]) -> None:
    pid = _make_project(pg_factory)
    svc = PostgresStorageService()
    svc.upload_file(f"projects/{pid}/files/1_a.c", b"a")
    svc.upload_file(f"projects/{pid}/files/2_b.c", b"b")
    svc.upload_file("misc/keep.c", b"k")
    with pg_factory() as db, db.begin():
        db.execute(text("DELETE FROM projects WHERE id = :p"), {"p": pid})
    assert _row_count(pg_factory) == 1


@pg_only
def test_total_quota_enforced(
    pg_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("POSTGRES_STORAGE_MAX_TOTAL_MB", str(10 / 1024))  # 10 KiB
    get_settings.cache_clear()
    svc = PostgresStorageService()
    svc.upload_file("misc/1", b"x" * 6000)
    with pytest.raises(StorageLimitError):
        svc.upload_file("misc/2", b"x" * 6000)
    # Overwriting an existing key only counts its new size.
    svc.upload_file("misc/1", b"x" * 9000)
    assert _row_count(pg_factory) == 1


@pg_only
def test_concurrent_writes_cannot_exceed_quota(
    pg_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("POSTGRES_STORAGE_MAX_TOTAL_MB", str(20 / 1024))  # 20 KiB
    get_settings.cache_clear()
    svc = PostgresStorageService()
    n = 12
    barrier = threading.Barrier(n)
    outcomes: list[str] = [""] * n

    def worker(i: int) -> None:
        barrier.wait()
        try:
            svc.upload_file(f"misc/race_{i}", b"r" * 4096)
            outcomes[i] = "ok"
        except StorageLimitError:
            outcomes[i] = "full"

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert outcomes.count("ok") == 5  # 5 * 4096 <= 20480 < 6 * 4096
    assert outcomes.count("full") == n - 5
    with pg_factory() as db:
        total = db.execute(select(func.sum(StoredObject.size_bytes))).scalar_one()
    assert int(total) <= 20 * 1024


@pg_only
def test_delete_orphans(pg_factory: sessionmaker[Session]) -> None:
    svc = PostgresStorageService()
    for k in ("misc/live", "misc/dead1", "misc/dead2"):
        svc.upload_file(k, b"z")
    assert svc.delete_orphans({"misc/live"}) == 2
    assert _row_count(pg_factory) == 1


def test_module_exports() -> None:
    assert storage_module.PostgresStorageService is PostgresStorageService


def test_storage_limit_maps_to_413() -> None:
    import asyncio
    import json

    from starlette.requests import Request

    from app.main import storage_limit_exception_handler

    request = Request(
        {"type": "http", "method": "POST", "path": "/", "headers": [], "query_string": b""}
    )
    response = asyncio.run(
        storage_limit_exception_handler(request, StorageLimitError("too big for this deployment"))
    )
    assert response.status_code == 413
    body = json.loads(bytes(response.body))
    assert body["code"] == "storage_limit"
    assert "too big" in body["detail"]
