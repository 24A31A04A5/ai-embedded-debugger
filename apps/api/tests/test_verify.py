from __future__ import annotations

import uuid
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.core.auth import get_current_user
from app.core.database import get_db
from app.main import app
from app.models.project import Project
from app.models.user import User
from app.services.compiler import (
    BOARD_TARGETS,
    _VERIFY_SEMAPHORE,
    _sanitized_subprocess_env,
    find_arduino_cli,
    find_board_gcc,
    list_installed_cores,
)


@pytest.fixture
def mock_user() -> User:
    return User(
        id=uuid.uuid4(),
        email="verify@example.com",
        clerk_id="user_verify_test",
        auth_provider="clerk",
        plan="free",
    )


@pytest.fixture
def mock_project(mock_user: User) -> Project:
    return Project(
        id=uuid.uuid4(),
        owner_id=mock_user.id,
        name="Verify Test Project",
        status="active",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )


def _override_auth_and_db(mock_user: User, mock_project: Project) -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = mock_project
    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db


def test_verify_unsupported_board_reports_unavailable(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "stm32",
                "filename": "main.c",
                "content": "int main(void) { return 0; }",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["available"] is False
        assert data["supported"] is False
        assert data["success"] is False
        assert "not installed" in data["unavailable_reason"].lower()
    finally:
        app.dependency_overrides.clear()


def test_verify_unsupported_extension_reports_unavailable(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "script.py",
                "content": "print('hello')",
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["available"] is False
        assert data["supported"] is False
        assert data["success"] is False
    finally:
        app.dependency_overrides.clear()


def test_verify_missing_toolchain_returns_honest_unavailable(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        with (
            patch("app.services.compiler.find_arduino_cli", return_value=None),
            patch("app.services.compiler.find_board_gcc", return_value=None),
        ):
            res = client.post(
                f"/v1/projects/{mock_project.id}/verify",
                json={
                    "board_type": "arduino-uno",
                    "filename": "blink.ino",
                    "content": "void setup() {}\nvoid loop() {}",
                },
            )
            assert res.status_code == 200
            data = res.json()
            assert data["available"] is False
            assert data["success"] is False
            assert "arduino-cli" in data["unavailable_reason"].lower()
    finally:
        app.dependency_overrides.clear()


def test_verify_capabilities_endpoint(mock_user: User, mock_project: Project) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        res = client.get("/v1/verify/capabilities")
        assert res.status_code == 200
        data = res.json()
        assert "arduino_cli_found" in data
        assert isinstance(data["boards"], list)
        board_ids = {item["board_type"] for item in data["boards"]}
        assert {"arduino-uno", "esp32", "stm32"}.issubset(board_ids)
    finally:
        app.dependency_overrides.clear()


@pytest.mark.skipif(
    not find_arduino_cli() or "arduino:avr" not in list_installed_cores(find_arduino_cli()),
    reason="arduino-cli with arduino:avr core not installed in this environment",
)
def test_real_arduino_cli_compile_success_and_diagnostic_error(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        ok_res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "blink.ino",
                "content": (
                    "void setup() { pinMode(13, OUTPUT); }\n"
                    "void loop() { digitalWrite(13, HIGH); }\n"
                ),
            },
        )
        assert ok_res.status_code == 200
        ok_data = ok_res.json()
        assert ok_data["available"] is True
        assert ok_data["success"] is True
        assert ok_data["fqbn"] == "arduino:avr:uno"
        assert ok_data["toolchain"] == "arduino-cli"

        bad_res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "broken.ino",
                "content": (
                    "void setup() {\n"
                    "  missing_symbol = 42;\n"
                    "}\n"
                    "void loop() {}\n"
                ),
            },
        )
        assert bad_res.status_code == 200
        bad_data = bad_res.json()
        assert bad_data["available"] is True
        assert bad_data["success"] is False
        assert len(bad_data["diagnostics"]) >= 1
        assert bad_data["diagnostics"][0]["severity"] == "error"
        assert bad_data["diagnostics"][0]["file"] == "broken.ino"
        assert bad_data["diagnostics"][0]["line"] == 2
    finally:
        app.dependency_overrides.clear()


@pytest.mark.skipif(
    find_board_gcc(BOARD_TARGETS["arduino-uno"], is_cpp=False) is None,
    reason="avr-gcc not installed in this environment",
)
def test_real_gcc_syntax_check_for_standalone_c_file(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "testing program.c",
                "content": (
                    "#include <stdio.h>\n"
                    "int main(void) {\n"
                    "  int a = 1\n"
                    "  return a;\n"
                    "}\n"
                ),
            },
        )
        assert res.status_code == 200
        data = res.json()
        assert data["available"] is True
        assert data["success"] is False
        assert len(data["diagnostics"]) >= 1
        assert data["diagnostics"][0]["file"] == "testing program.c"
        assert data["diagnostics"][0]["severity"] == "error"
    finally:
        app.dependency_overrides.clear()


def test_verify_requires_authentication() -> None:
    app.dependency_overrides.clear()
    client = TestClient(app)
    cap_res = client.get("/v1/verify/capabilities")
    assert cap_res.status_code in (401, 403)
    ver_res = client.post(
        f"/v1/projects/{uuid.uuid4()}/verify",
        json={"board_type": "arduino-uno", "filename": "blink.ino", "content": "void setup(){}"},
    )
    assert ver_res.status_code in (401, 403)


def test_verify_disabled_fail_closed_in_production(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    fake_settings = MagicMock(app_env="production", enable_remote_compiler_verify=False)
    try:
        with (
            patch("app.services.compiler.get_settings", return_value=fake_settings),
            patch("app.services.compiler._run_isolated_subprocess") as mock_proc,
        ):
            cap_res = client.get("/v1/verify/capabilities")
            assert cap_res.status_code == 200
            cap_data = cap_res.json()
            assert cap_data["arduino_cli_found"] is False
            assert all(b["supported"] is False for b in cap_data["boards"])

            ver_res = client.post(
                f"/v1/projects/{mock_project.id}/verify",
                json={
                    "board_type": "arduino-uno",
                    "filename": "blink.ino",
                    "content": "void setup() {}\nvoid loop() {}",
                },
            )
            assert ver_res.status_code == 200
            ver_data = ver_res.json()
            assert ver_data["available"] is False
            assert ver_data["supported"] is False
            assert "production" in ver_data["unavailable_reason"].lower()
            mock_proc.assert_not_called()
    finally:
        app.dependency_overrides.clear()


def test_verify_rejects_oversized_payload_and_unsafe_includes(
    mock_user: User, mock_project: Project
) -> None:
    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    try:
        oversized = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "huge.c",
                "content": "a" * 260_000,
            },
        )
        assert oversized.status_code == 422

        with patch("app.services.compiler._run_isolated_subprocess") as mock_proc:
            abs_include = client.post(
                f"/v1/projects/{mock_project.id}/verify",
                json={
                    "board_type": "arduino-uno",
                    "filename": "bad.c",
                    "content": '#include "/etc/passwd"\nint main(void) { return 0; }',
                },
            )
            assert abs_include.status_code == 400
            traversal_include = client.post(
                f"/v1/projects/{mock_project.id}/verify",
                json={
                    "board_type": "arduino-uno",
                    "filename": "bad.c",
                    "content": '#include "../../secret.h"\nint main(void) { return 0; }',
                },
            )
            assert traversal_include.status_code == 400
            embed_res = client.post(
                f"/v1/projects/{mock_project.id}/verify",
                json={
                    "board_type": "arduino-uno",
                    "filename": "bad.c",
                    "content": '#embed "/etc/passwd"\nint main(void) { return 0; }',
                },
            )
            assert embed_res.status_code == 400
            mock_proc.assert_not_called()
    finally:
        app.dependency_overrides.clear()


def test_verify_strips_secrets_and_enforces_concurrency_limit(
    mock_user: User, mock_project: Project
) -> None:
    with patch.dict(
        "os.environ",
        {
            "DATABASE_URL": "postgresql://secret",
            "CLERK_SECRET_KEY": "sk_secret",
            "GROQ_API_KEY": "gsk_secret",
            "GEMINI_API_KEY": "ai_secret",
        },
        clear=False,
    ):
        clean_env = _sanitized_subprocess_env()
        assert "DATABASE_URL" not in clean_env
        assert "CLERK_SECRET_KEY" not in clean_env
        assert "GROQ_API_KEY" not in clean_env
        assert "GEMINI_API_KEY" not in clean_env

    _override_auth_and_db(mock_user, mock_project)
    client = TestClient(app)
    acquired = 0
    try:
        while _VERIFY_SEMAPHORE.acquire(blocking=False):
            acquired += 1
        busy_res = client.post(
            f"/v1/projects/{mock_project.id}/verify",
            json={
                "board_type": "arduino-uno",
                "filename": "blink.ino",
                "content": "void setup() {}\nvoid loop() {}",
            },
        )
        assert busy_res.status_code == 429
    finally:
        for _ in range(acquired):
            _VERIFY_SEMAPHORE.release()
        app.dependency_overrides.clear()
