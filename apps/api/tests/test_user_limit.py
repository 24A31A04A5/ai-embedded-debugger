"""Registered-user cap (MAX_REGISTERED_USERS, default 10).

Unit tests run everywhere with SQLite (only the users table is created). The PostgreSQL tests
exercise the advisory-lock path with real concurrent sessions; they run when
USER_LIMIT_TEST_DATABASE_URL points at a disposable PostgreSQL database. Each run works in its
own temporary schema, which is dropped afterwards.
"""

from __future__ import annotations

import os
import threading
import uuid
from collections.abc import Generator
from typing import Any

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, func, text
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.auth import get_current_user, provision_user
from app.core.config import get_settings
from app.models.user import User

PG_URL = os.getenv("USER_LIMIT_TEST_DATABASE_URL", "")


def _sqlite_engine() -> Engine:
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
    User.__table__.create(engine)  # type: ignore[attr-defined]
    return engine


@pytest.fixture
def sqlite_sessions() -> Generator[sessionmaker[Session], None, None]:
    engine = _sqlite_engine()
    yield sessionmaker(bind=engine)
    engine.dispose()


def _payload(n: int | str, email: str | None = None) -> dict[str, Any]:
    return {"sub": f"user_{n}", "email": email or f"user{n}@example.com"}


def _count(factory: sessionmaker[Session]) -> int:
    with factory() as db:
        return int(db.query(func.count(User.id)).scalar() or 0)


def test_default_cap_is_ten() -> None:
    assert get_settings().max_registered_users == 10


def test_cap_must_be_positive(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("MAX_REGISTERED_USERS", "0")
    get_settings.cache_clear()
    with pytest.raises(ValueError):
        get_settings()


def test_first_ten_users_are_admitted_and_eleventh_rejected(
    sqlite_sessions: sessionmaker[Session],
) -> None:
    for i in range(10):
        with sqlite_sessions() as db:
            user = get_current_user(_payload(i), db)
            assert user.clerk_id == f"user_{i}"
    assert _count(sqlite_sessions) == 10

    with sqlite_sessions() as db, pytest.raises(HTTPException) as exc:
        get_current_user(_payload(10), db)
    assert exc.value.status_code == 403
    detail = exc.value.detail
    assert isinstance(detail, dict)
    assert detail["code"] == "user_limit_reached"
    assert "limited to 10 users" in detail["message"]
    assert detail["retryable"] is False
    assert _count(sqlite_sessions) == 10


def test_existing_users_keep_access_when_full(sqlite_sessions: sessionmaker[Session]) -> None:
    for i in range(10):
        with sqlite_sessions() as db:
            get_current_user(_payload(i), db)

    for i in range(10):
        with sqlite_sessions() as db:
            assert get_current_user(_payload(i), db).clerk_id == f"user_{i}"
    assert _count(sqlite_sessions) == 10


def test_repeat_logins_and_devices_count_once(sqlite_sessions: sessionmaker[Session]) -> None:
    ids = set()
    for _ in range(25):  # same Clerk user from many sessions/devices
        with sqlite_sessions() as db:
            ids.add(get_current_user(_payload("same"), db).id)
    assert len(ids) == 1
    assert _count(sqlite_sessions) == 1


def test_users_above_cap_from_before_are_not_locked_out(
    sqlite_sessions: sessionmaker[Session],
) -> None:
    with sqlite_sessions() as db:
        for i in range(12):  # rows that existed before the cap was introduced
            db.add(User(id=uuid.uuid4(), clerk_id=f"user_{i}", email=f"user{i}@example.com"))
        db.commit()
    with sqlite_sessions() as db:
        assert get_current_user(_payload(11), db).clerk_id == "user_11"
    with sqlite_sessions() as db, pytest.raises(HTTPException):
        get_current_user(_payload(99), db)


def test_cap_is_configurable(
    sqlite_sessions: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("MAX_REGISTERED_USERS", "2")
    get_settings.cache_clear()
    for i in range(2):
        with sqlite_sessions() as db:
            get_current_user(_payload(i), db)
    with sqlite_sessions() as db, pytest.raises(HTTPException) as exc:
        get_current_user(_payload(2), db)
    assert "limited to 2 users" in exc.value.detail["message"]  # type: ignore[index]


def test_missing_sub_is_still_401(sqlite_sessions: sessionmaker[Session]) -> None:
    with sqlite_sessions() as db, pytest.raises(HTTPException) as exc:
        get_current_user({"email": "x@example.com"}, db)
    assert exc.value.status_code == 401
    assert _count(sqlite_sessions) == 0


def test_email_owned_by_another_account_returns_409(
    sqlite_sessions: sessionmaker[Session],
) -> None:
    with sqlite_sessions() as db:
        get_current_user(_payload("a", "shared@example.com"), db)
    with sqlite_sessions() as db, pytest.raises(HTTPException) as exc:
        get_current_user(_payload("b", "shared@example.com"), db)
    assert exc.value.status_code == 409
    assert _count(sqlite_sessions) == 1


# --------------------------------------------------------------------------- PostgreSQL

pg_only = pytest.mark.skipif(
    not PG_URL, reason="USER_LIMIT_TEST_DATABASE_URL not set (disposable PostgreSQL needed)"
)


@pytest.fixture
def pg_sessions() -> Generator[sessionmaker[Session], None, None]:
    schema = f"user_cap_test_{uuid.uuid4().hex[:12]}"
    admin = create_engine(PG_URL)
    with admin.begin() as conn:
        conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_engine(
        PG_URL,
        pool_size=30,
        max_overflow=10,
        connect_args={"options": f"-csearch_path={schema}"},
    )

    User.__table__.create(engine)  # type: ignore[attr-defined]
    try:
        yield sessionmaker(bind=engine)
    finally:
        engine.dispose()
        with admin.begin() as conn:
            conn.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        admin.dispose()


def _race(factory: sessionmaker[Session], payloads: list[dict[str, Any]]) -> list[Any]:
    barrier = threading.Barrier(len(payloads))
    results: list[Any] = [None] * len(payloads)

    def worker(i: int) -> None:
        with factory() as db:
            barrier.wait()
            try:
                results[i] = get_current_user(payloads[i], db).clerk_id
            except HTTPException as e:
                results[i] = e.status_code

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(len(payloads))]
    for t in threads:
        t.start()
    for t in threads:
        t.join(timeout=60)
    return results


@pg_only
def test_pg_concurrent_first_time_signups_never_exceed_cap(
    pg_sessions: sessionmaker[Session],
) -> None:
    results = _race(pg_sessions, [_payload(i) for i in range(25)])
    admitted = [r for r in results if isinstance(r, str)]
    rejected = [r for r in results if r == 403]
    assert len(admitted) == 10
    assert len(rejected) == 15
    assert _count(pg_sessions) == 10


@pg_only
def test_pg_concurrent_logins_of_one_new_user_create_one_row(
    pg_sessions: sessionmaker[Session],
) -> None:
    results = _race(pg_sessions, [_payload("same") for _ in range(20)])
    assert results == ["user_same"] * 20
    assert _count(pg_sessions) == 1


@pg_only
def test_pg_eleventh_user_rejected_and_members_keep_access_under_race(
    pg_sessions: sessionmaker[Session],
) -> None:
    for i in range(9):
        with pg_sessions() as db:
            provision_user(db, clerk_id=f"user_{i}", email=f"user{i}@example.com")
    # One slot left: two newcomers race for it while all nine members sign in again.
    payloads = [_payload("new_a"), _payload("new_b")] + [_payload(i) for i in range(9)]
    results = _race(pg_sessions, payloads)
    newcomers = results[:2]
    assert sorted(map(str, newcomers)) in (["403", "user_new_a"], ["403", "user_new_b"])
    assert results[2:] == [f"user_{i}" for i in range(9)]
    assert _count(pg_sessions) == 10
    with pg_sessions() as db, pytest.raises(HTTPException) as exc:
        get_current_user(_payload("eleventh"), db)
    assert exc.value.status_code == 403


@pg_only
def test_pg_full_cap_returning_members_and_newcomers_race_repeatedly(
    pg_sessions: sessionmaker[Session],
) -> None:
    for i in range(10):
        with pg_sessions() as db:
            provision_user(db, clerk_id=f"user_{i}", email=f"user{i}@example.com")
    # Three rounds: all ten members sign in again from a second device while eight newcomers try.
    for rnd in range(3):
        payloads = [_payload(i) for i in range(10)] + [_payload(f"r{rnd}_n{j}") for j in range(8)]
        results = _race(pg_sessions, payloads)
        assert results[:10] == [f"user_{i}" for i in range(10)]
        assert results[10:] == [403] * 8
        assert _count(pg_sessions) == 10
