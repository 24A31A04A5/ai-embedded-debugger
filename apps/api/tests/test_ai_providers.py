from __future__ import annotations

import asyncio
import json
import logging
import uuid
from collections.abc import AsyncGenerator
from typing import Any
from unittest.mock import MagicMock, patch

import httpx
import pytest

from app.ai import providers
from app.ai.errors import (
    AIFallbackError,
    AIProviderError,
    AIResponseValidationError,
    classify_provider_exception,
    log_ai_failure,
)
from app.ai.groq import analyze_debugging_context as analyze_with_groq
from app.core.config import Settings
from app.schemas.context import (
    AssembledDebugContext,
    DocumentContext,
    ProjectContext,
)
from app.schemas.debug import DebugResponse, DocumentCitation


def _settings(**overrides: object) -> Settings:
    values: dict[str, object] = {
        "database_url": "postgresql+psycopg://test:test@localhost/test",
        "ai_provider": "groq",
        "ai_fallback_provider": "gemini",
        "groq_api_key": "groq-test-key",
        "groq_model": "openai/gpt-oss-120b",
        "gemini_api_key": "gemini-test-key",
        "gemini_model": "gemini-2.5-flash",
        "ai_provider_max_retries": 0,
        "ai_retry_base_delay_seconds": 0,
    }
    values.update(overrides)
    return Settings(**values)  # type: ignore[arg-type]


def _context() -> AssembledDebugContext:
    return AssembledDebugContext(
        project=ProjectContext(project_id=uuid.uuid4(), project_name="Test project"),
        firmware_code="void setup() {}",
    )


def _diagnosis(**overrides: object) -> DebugResponse:
    return DebugResponse(
        problem_observed="Mocked diagnostic",
        evidence_used=["void setup() {}"],
        likely_causes=[],
        recommended_steps=["Verify the board connection."],
        proposed_fix="Suggested: verify the board connection.",
        **overrides,  # type: ignore[arg-type]
    )


def _http_error(status_code: int) -> httpx.HTTPStatusError:
    response = httpx.Response(status_code, request=httpx.Request("POST", "https://api.test"))
    return httpx.HTTPStatusError("provider error", request=response.request, response=response)


def test_provider_settings_load_from_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AI_PROVIDER", "GroQ")
    monkeypatch.setenv("GROQ_API_KEY", "groq-test-key")
    monkeypatch.setenv("GROQ_MODEL", "openai/gpt-oss-120b")
    monkeypatch.setenv("AI_FALLBACK_PROVIDER", "Gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "gemini-test-key")
    monkeypatch.setenv("GEMINI_MODEL", "gemini-2.5-flash")

    settings = Settings(
        _env_file=None,  # type: ignore[call-arg]
        database_url="postgresql+psycopg://test:test@localhost/test",
    )

    assert settings.ai_provider == "groq"
    assert settings.ai_fallback_provider == "gemini"
    assert settings.groq_model == "openai/gpt-oss-120b"
    assert settings.gemini_model == "gemini-2.5-flash"


def test_groq_request_uses_configured_model_and_validates_response() -> None:
    diagnosis = _diagnosis()
    response = httpx.Response(
        200,
        json={"choices": [{"message": {"content": diagnosis.model_dump_json()}}]},
        request=httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions"),
    )
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = response

    with patch("app.ai.groq.httpx.Client", return_value=mock_client):
        result = analyze_with_groq(_context(), _settings())

    assert result == diagnosis
    request_payload = mock_client.post.call_args.kwargs["json"]
    assert request_payload["model"] == "openai/gpt-oss-120b"
    assert request_payload["response_format"] == {"type": "json_object"}
    assert request_payload["reasoning_format"] == "hidden"
    assert "You are an expert embedded systems" in request_payload["messages"][0]["content"]
    assert "void setup() {}" in request_payload["messages"][0]["content"]
    assert (
        "Return only a JSON object matching this diagnosis schema"
        in request_payload["messages"][0]["content"]
    )
    assert '"problem_observed"' in request_payload["messages"][0]["content"]


def test_groq_response_is_still_validated_against_debug_response_schema() -> None:
    response = httpx.Response(
        200,
        json={
            "choices": [
                {
                    "message": {
                        "content": json.dumps({"problem_observed": "missing required fields"})
                    }
                }
            ]
        },
        request=httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions"),
    )
    mock_client = MagicMock()
    mock_client.__enter__.return_value = mock_client
    mock_client.post.return_value = response

    with patch("app.ai.groq.httpx.Client", return_value=mock_client):
        with pytest.raises(AIResponseValidationError):
            analyze_with_groq(_context(), _settings())


def test_provider_rejection_diagnostic_is_logged_without_secrets_or_source(
    caplog: pytest.LogCaptureFixture,
) -> None:
    api_key = "gsk_" + "A" * 24
    response = httpx.Response(
        400,
        json={
            "error": {
                "code": "invalid_parameter",
                "message": f"Unsupported parameter; source private source; key {api_key}",
            }
        },
        request=httpx.Request("POST", "https://api.groq.com/openai/v1/chat/completions"),
    )
    with pytest.raises(httpx.HTTPStatusError) as error:
        response.raise_for_status()

    with caplog.at_level(logging.ERROR):
        log_ai_failure(
            logging.getLogger("test.ai_provider"),
            "AI analysis",
            error.value,
            sensitive_values=["private source", api_key],
        )

    assert "invalid_parameter" in caplog.text
    assert "Unsupported parameter" in caplog.text
    assert "private source" not in caplog.text
    assert api_key not in caplog.text


@pytest.mark.parametrize("status_code", [429, 500, 502, 503, 504])
def test_transient_primary_status_falls_back_to_gemini(status_code: int) -> None:
    settings = _settings()
    result = _diagnosis()
    with (
        patch(
            "app.ai.providers._analyze_with_provider",
            side_effect=[_http_error(status_code), result],
        ) as analyze,
        patch("app.ai.providers.time.sleep"),
    ):
        actual = providers.analyze_debugging_context(_context(), settings)

    assert actual == result
    assert [call.args[0] for call in analyze.call_args_list] == ["groq", "gemini"]


def test_primary_timeout_is_retried_before_success() -> None:
    settings = _settings(ai_provider_max_retries=1)
    result = _diagnosis()
    with (
        patch(
            "app.ai.providers._analyze_with_provider",
            side_effect=[httpx.ReadTimeout("timed out"), result],
        ) as analyze,
        patch("app.ai.providers.time.sleep") as sleep,
    ):
        actual = providers.analyze_debugging_context(_context(), settings)

    assert actual == result
    assert [call.args[0] for call in analyze.call_args_list] == ["groq", "groq"]
    sleep.assert_called_once()


def test_primary_timeout_falls_back_after_retry_budget_is_exhausted() -> None:
    result = _diagnosis()
    with patch(
        "app.ai.providers._analyze_with_provider",
        side_effect=[httpx.ReadTimeout("timed out"), result],
    ) as analyze:
        actual = providers.analyze_debugging_context(_context(), _settings())

    assert actual == result
    assert [call.args[0] for call in analyze.call_args_list] == ["groq", "gemini"]


@pytest.mark.parametrize(
    "error",
    [
        _http_error(401),
        _http_error(400),
        AIResponseValidationError("groq"),
    ],
)
def test_non_transient_or_invalid_primary_response_does_not_fallback(
    error: Exception,
) -> None:
    with patch("app.ai.providers._analyze_with_provider", side_effect=error) as analyze:
        with pytest.raises((AIProviderError, AIResponseValidationError)):
            providers.analyze_debugging_context(_context(), _settings())

    analyze.assert_called_once()


def test_both_providers_unavailable_returns_safe_fallback_error() -> None:
    with (
        patch(
            "app.ai.providers._analyze_with_provider",
            side_effect=[_http_error(503), _http_error(504)],
        ),
        pytest.raises(AIFallbackError),
    ):
        providers.analyze_debugging_context(_context(), _settings())


def test_citations_are_rebuilt_from_retrieved_document_context() -> None:
    document = DocumentContext(
        doc_id="doc-1",
        title="Board Reference",
        snippet="Authoritative retrieved excerpt.",
        chunk_id="chunk-1",
        page_number=12,
    )
    context = _context().model_copy(update={"document_context": [document]})
    result = _diagnosis(
        datasheet_citations=[
            DocumentCitation(
                chunk_id="chunk-1",
                document_id="invented-document-id",
                document_name="Invented title",
                page_number=999,
                relevant_snippet="Invented evidence.",
            ),
            DocumentCitation(
                chunk_id="invented-chunk-id",
                document_name="Not retrieved",
            ),
        ]
    )

    normalized = providers._normalize_citations(result, context)

    assert normalized.datasheet_citations == [
        DocumentCitation(
            chunk_id="chunk-1",
            document_id="doc-1",
            document_name="Board Reference",
            page_number=12,
            relevant_snippet="Authoritative retrieved excerpt.",
        )
    ]


def test_stream_fallback_after_partial_primary_output_never_mixes_responses() -> None:
    context = _context()
    settings = _settings()
    expected = _diagnosis().model_dump_json()

    async def failing_primary_stream(
        *args: object,
        **kwargs: object,
    ) -> AsyncGenerator[str, None]:
        yield '{"problem_observed":"partial primary'
        raise httpx.ReadTimeout("stream interrupted")

    async def successful_fallback_stream(
        *args: object,
        **kwargs: object,
    ) -> AsyncGenerator[str, None]:
        yield expected

    async def collect() -> str:
        return "".join(
            [
                chunk
                async for chunk in providers.analyze_debugging_context_stream(
                    context,
                    settings,
                )
            ]
        )

    with (
        patch("app.ai.groq.analyze_debugging_context_stream", failing_primary_stream),
        patch("app.ai.gemini.analyze_debugging_context_stream", successful_fallback_stream),
        patch("app.ai.providers.asyncio.sleep"),
    ):
        output = asyncio.run(collect())

    assert output == expected
    assert "partial primary" not in output


def test_groq_async_stream_uses_json_object_and_validates_response() -> None:
    diagnosis = _diagnosis()
    model_response = diagnosis.model_dump_json()
    emitted_events = [
        "data: "
        + json.dumps(
            {"choices": [{"delta": {"content": model_response}}]},
        ),
        "data: [DONE]",
    ]

    class MockStreamResponse:
        def raise_for_status(self) -> None:
            return None

        async def aiter_lines(self) -> AsyncGenerator[str, None]:
            for event in emitted_events:
                yield event

    class MockStreamContext:
        async def __aenter__(self) -> MockStreamResponse:
            return MockStreamResponse()

        async def __aexit__(self, *args: object) -> None:
            return None

    class MockAsyncClient:
        async def __aenter__(self) -> MockAsyncClient:
            return self

        async def __aexit__(self, *args: object) -> None:
            return None

        request_kwargs: dict[str, Any] = {}

        def stream(self, *args: object, **kwargs: Any) -> MockStreamContext:
            self.request_kwargs = kwargs
            return MockStreamContext()

    client = MockAsyncClient()

    async def collect() -> list[str]:
        from app.ai.groq import analyze_debugging_context_stream

        return [chunk async for chunk in analyze_debugging_context_stream(_context(), _settings())]

    with patch("app.ai.groq.httpx.AsyncClient", return_value=client):
        output = asyncio.run(collect())

    assert output == [model_response]
    request_payload = client.request_kwargs["json"]
    assert request_payload["stream"] is True
    assert request_payload["response_format"] == {"type": "json_object"}


def test_stream_fallback_failure_emits_no_partial_response() -> None:
    context = _context()
    settings = _settings()
    emitted: list[str] = []

    async def failing_primary_stream(
        *args: object,
        **kwargs: object,
    ) -> AsyncGenerator[str, None]:
        yield '{"problem_observed":"partial primary'
        raise httpx.ReadTimeout("stream interrupted")

    async def failing_fallback_stream(
        *args: object,
        **kwargs: object,
    ) -> AsyncGenerator[str, None]:
        raise httpx.HTTPStatusError(
            "unauthorized",
            request=httpx.Request("POST", "https://api.test"),
            response=httpx.Response(
                401,
                request=httpx.Request("POST", "https://api.test"),
            ),
        )
        yield ""

    async def collect() -> None:
        async for chunk in providers.analyze_debugging_context_stream(context, settings):
            emitted.append(chunk)

    with (
        patch("app.ai.groq.analyze_debugging_context_stream", failing_primary_stream),
        patch("app.ai.gemini.analyze_debugging_context_stream", failing_fallback_stream),
        patch("app.ai.providers.asyncio.sleep"),
        pytest.raises(AIFallbackError),
    ):
        asyncio.run(collect())

    assert emitted == []


def test_missing_primary_key_uses_configured_fallback_provider() -> None:
    settings = _settings(groq_api_key="", gemini_api_key="gemini-valid")
    expected = _diagnosis()
    with patch("app.ai.gemini.analyze_debugging_context", return_value=expected) as gem:
        result = providers.analyze_debugging_context(_context(), settings)
    assert result == expected
    gem.assert_called_once()


def test_missing_all_provider_keys_raises_configuration_error() -> None:
    settings = _settings(groq_api_key="   ", gemini_api_key="")
    with pytest.raises(AIProviderError) as exc_info:
        providers.analyze_debugging_context(_context(), settings)
    assert exc_info.value.category == "configuration"
    detail = classify_provider_exception("groq", exc_info.value)
    assert detail.retryable is False


def test_transient_primary_failure_does_not_claim_unconfigured_fallback() -> None:
    settings = _settings(groq_api_key="groq-test-key", gemini_api_key="")
    with patch(
        "app.ai.providers._analyze_with_provider",
        side_effect=_http_error(503),
    ) as analyze:
        with pytest.raises(AIProviderError) as exc_info:
            providers.analyze_debugging_context(_context(), settings)
    assert exc_info.value.provider == "groq"
    assert exc_info.value.category == "upstream_unavailable"
    analyze.assert_called_once()
