import json
import uuid
from datetime import UTC, datetime
from unittest.mock import MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.ai.errors import AIFallbackError, AIProviderError
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.main import app
from app.models.debug_message import DebugMessage
from app.models.debug_session import DebugSession
from app.models.project import Project
from app.models.user import User
from app.schemas.context import AssembledDebugContext, ProjectContext
from app.schemas.debug import DebugResponse, LikelyCause


@pytest.fixture
def mock_user() -> User:
    return User(
        id=uuid.uuid4(),
        email="testuser@example.com",
        clerk_id="user_clerk_sessions",
        auth_provider="clerk",
        plan="free",
    )


@pytest.fixture
def mock_project(mock_user: User) -> Project:
    return Project(
        id=uuid.uuid4(),
        owner_id=mock_user.id,
        name="ESP32 Test Project",
        description="Test",
        status="active",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )


MOCK_DIAGNOSIS = DebugResponse(
    problem_observed="Test problem",
    evidence_used=["evidence 1"],
    likely_causes=[LikelyCause(cause="test cause", plausibility="high")],
    recommended_steps=["step 1"],
    proposed_fix="test fix",
    corrected_code="int main() {}",
    risks_limitations=None,
    follow_up_required=None,
)


def test_create_session_calls_ai_and_persists(mock_user: User, mock_project: Project) -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = mock_project

    # Simulate commit by populating the session via refresh
    def fake_refresh(obj: object) -> None:
        if isinstance(obj, DebugSession):
            obj.created_at = datetime.now(UTC)
            obj.updated_at = datetime.now(UTC)
            # Simulate lazy-loaded messages
            obj.messages = []  # type: ignore[attr-defined]

    mock_db.refresh.side_effect = fake_refresh

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db

    client = TestClient(app)
    try:
        with patch("app.routers.sessions.analyze_debugging_context", return_value=MOCK_DIAGNOSIS):
            response = client.post(
                f"/v1/projects/{mock_project.id}/sessions",
                json={
                    "title": "My Debug Session",
                    "firmware_code": "void setup() {}",
                    "compiler_output": "error: missing ;",
                    "serial_logs": "",
                },
            )
        assert response.status_code == 201
        data = response.json()
        assert data["title"] == "My Debug Session"
        assert data["project_id"] == str(mock_project.id)
        # 3 domain adds: session + user message + assistant message
        from app.models.analytics_event import AnalyticsEvent

        domain_adds = [
            c for c in mock_db.add.call_args_list if not isinstance(c.args[0], AnalyticsEvent)
        ]
        assert len(domain_adds) == 3
        assert mock_db.commit.called
    finally:
        app.dependency_overrides.clear()


def test_failed_ai_fallback_does_not_create_session(
    mock_user: User,
    mock_project: Project,
) -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = mock_project
    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db
    context = AssembledDebugContext(
        project=ProjectContext(
            project_id=mock_project.id,
            project_name=mock_project.name,
        ),
        firmware_code="void setup() {}",
    )
    primary_error = AIProviderError("groq", "upstream_unavailable", retryable=True)
    fallback_error = AIProviderError("gemini", "upstream_unavailable", retryable=True)

    client = TestClient(app)
    try:
        with (
            patch(
                "app.routers.sessions.get_settings",
                return_value=get_settings().model_copy(update={"enable_mock_ai_responses": False}),
            ),
            patch("app.routers.sessions.ContextAssemblyService") as context_service,
            patch(
                "app.routers.sessions.analyze_debugging_context",
                side_effect=AIFallbackError(primary_error, fallback_error),
            ),
        ):
            context_service.return_value.assemble_context.return_value = context
            response = client.post(
                f"/v1/projects/{mock_project.id}/sessions",
                json={
                    "firmware_code": "void setup() {}",
                    "compiler_output": "",
                    "serial_logs": "",
                },
            )

        assert response.status_code == 500
        assert (
            "primary AI provider and its configured fallback"
            in response.json()["detail"]["message"]
        )
        mock_db.add.assert_not_called()
        mock_db.commit.assert_not_called()
    finally:
        app.dependency_overrides.clear()


def test_create_session_uses_mock_analysis_when_enabled(
    mock_user: User,
    mock_project: Project,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.return_value = mock_project

    def fake_refresh(obj: object) -> None:
        if isinstance(obj, DebugSession):
            obj.created_at = datetime.now(UTC)
            obj.updated_at = datetime.now(UTC)
            obj.messages = [  # type: ignore[attr-defined]
                call.args[0]
                for call in mock_db.add.call_args_list
                if isinstance(call.args[0], DebugMessage) and call.args[0].session_id == obj.id
            ]
            for message in obj.messages:  # type: ignore[attr-defined]
                message.created_at = datetime.now(UTC)

    mock_db.refresh.side_effect = fake_refresh

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db
    mock_context = AssembledDebugContext(
        project=ProjectContext(
            project_id=mock_project.id,
            project_name=mock_project.name,
        ),
        firmware_code="void loop() { delay(1000); }",
    )
    monkeypatch.setattr(
        "app.routers.sessions.get_settings",
        lambda: type(
            "MockSettings",
            (),
            {"enable_mock_ai_responses": True, "gemini_api_key": ""},
        )(),
    )

    client = TestClient(app)
    try:
        with (
            patch("app.routers.sessions.ContextAssemblyService") as context_service,
            patch(
                "app.routers.sessions.analyze_debugging_context",
                side_effect=AssertionError("Gemini must not be called in mock mode"),
            ),
        ):
            context_service.return_value.assemble_context.return_value = mock_context
            response = client.post(
                f"/v1/projects/{mock_project.id}/sessions",
                json={
                    "firmware_code": "void loop() { delay(1000); }",
                    "compiler_output": "",
                    "serial_logs": "",
                },
            )

        assert response.status_code == 201
        assistant_message = next(
            message for message in response.json()["messages"] if message["role"] == "assistant"
        )
        diagnosis = json.loads(assistant_message["content"])
        assert diagnosis["problem_observed"].startswith(
            "Mock analysis: Potential timing/blocking issue."
        )
        assert "Replace blocking delays" in diagnosis["proposed_fix"]
        assert "MOCK response for development only" in diagnosis["risks_limitations"]
    finally:
        app.dependency_overrides.clear()


def test_list_sessions(mock_user: User, mock_project: Project) -> None:
    mock_db = MagicMock()

    session_1 = DebugSession(
        id=uuid.uuid4(),
        project_id=mock_project.id,
        user_id=mock_user.id,
        title="Session 1",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )

    # First filter call returns project, second returns sessions list
    call_count = [0]

    def fake_filter(*args, **kwargs):  # type: ignore[no-untyped-def]
        call_count[0] += 1
        result = MagicMock()
        if call_count[0] == 1:
            result.first.return_value = mock_project
        else:
            result.order_by.return_value.all.return_value = [session_1]
        return result

    mock_db.query.return_value.filter.side_effect = fake_filter

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db

    client = TestClient(app)
    try:
        response = client.get(f"/v1/projects/{mock_project.id}/sessions")
        assert response.status_code == 200
        data = response.json()
        assert len(data) == 1
        assert data[0]["title"] == "Session 1"
    finally:
        app.dependency_overrides.clear()


def test_get_session_detail(mock_user: User, mock_project: Project) -> None:
    session_id = uuid.uuid4()
    msg = DebugMessage(
        id=uuid.uuid4(),
        session_id=session_id,
        role="assistant",
        content='{"problem_observed": "test"}',
        created_at=datetime.now(UTC),
    )
    session = DebugSession(
        id=session_id,
        project_id=mock_project.id,
        user_id=mock_user.id,
        title="Detail Session",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )
    session.messages = [msg]  # type: ignore[assignment]

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [mock_project, session]

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db

    client = TestClient(app)
    try:
        response = client.get(f"/v1/projects/{mock_project.id}/sessions/{session_id}")
        assert response.status_code == 200
        data = response.json()
        assert data["title"] == "Detail Session"
        assert len(data["messages"]) == 1
        assert data["messages"][0]["role"] == "assistant"
    finally:
        app.dependency_overrides.clear()


def test_delete_session(mock_user: User, mock_project: Project) -> None:
    session_id = uuid.uuid4()
    session = DebugSession(
        id=session_id,
        project_id=mock_project.id,
        user_id=mock_user.id,
        title="To Delete",
        created_at=datetime.now(UTC),
        updated_at=datetime.now(UTC),
    )

    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [mock_project, session]

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db

    client = TestClient(app)
    try:
        response = client.delete(f"/v1/projects/{mock_project.id}/sessions/{session_id}")
        assert response.status_code == 204
        assert mock_db.delete.called
        assert mock_db.commit.called
    finally:
        app.dependency_overrides.clear()


def test_session_not_found(mock_user: User, mock_project: Project) -> None:
    mock_db = MagicMock()
    mock_db.query.return_value.filter.return_value.first.side_effect = [mock_project, None]

    app.dependency_overrides[get_current_user] = lambda: mock_user
    app.dependency_overrides[get_db] = lambda: mock_db

    client = TestClient(app)
    try:
        response = client.get(f"/v1/projects/{mock_project.id}/sessions/{uuid.uuid4()}")
        assert response.status_code == 404
        assert response.json()["detail"] == "Session not found"
    finally:
        app.dependency_overrides.clear()
