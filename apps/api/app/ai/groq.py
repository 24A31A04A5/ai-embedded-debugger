from __future__ import annotations

import json
from collections.abc import AsyncGenerator
from typing import Any

import httpx
from pydantic import TypeAdapter, ValidationError

from app.ai.errors import AIResponseValidationError
from app.ai.gemini import SYSTEM_INSTRUCTION, build_analysis_prompt
from app.core.config import Settings, get_settings
from app.schemas.context import AssembledDebugContext
from app.schemas.debug import DebugResponse

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"


def _analysis_prompt(context: AssembledDebugContext) -> str:
    schema = json.dumps(
        DebugResponse.model_json_schema(mode="validation"),
        ensure_ascii=False,
        separators=(",", ":"),
    )
    return (
        f"{SYSTEM_INSTRUCTION.strip()}\n\n{build_analysis_prompt(context)}\n\n"
        "Return only a JSON object matching this diagnosis schema:\n"
        f"{schema}"
    )


def _request_body(
    settings: Settings,
    prompt: str,
    *,
    streaming: bool,
) -> dict[str, Any]:
    body: dict[str, Any] = {
        "model": settings.groq_model,
        "messages": [
            {
                "role": "user",
                "content": prompt,
            },
        ],
        "temperature": 0.2,
        "max_completion_tokens": 8192,
        "reasoning_format": "hidden",
        "stream": streaming,
        "response_format": {"type": "json_object"},
    }
    return body


def _parse_diagnosis(content: str) -> DebugResponse:
    try:
        parsed = json.loads(content)
        return TypeAdapter(DebugResponse).validate_python(parsed)
    except (json.JSONDecodeError, ValidationError, TypeError) as error:
        raise AIResponseValidationError("groq") from error


def _extract_message_content(response_data: Any) -> str:
    try:
        content = response_data["choices"][0]["message"]["content"]
    except (IndexError, KeyError, TypeError) as error:
        raise AIResponseValidationError("groq") from error
    if not isinstance(content, str) or not content:
        raise AIResponseValidationError("groq")
    return content


def _headers(settings: Settings) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {settings.groq_api_key}",
        "Content-Type": "application/json",
    }


def _timeout(settings: Settings) -> httpx.Timeout:
    return httpx.Timeout(settings.ai_provider_timeout_seconds)


def analyze_debugging_context(
    context: AssembledDebugContext,
    settings: Settings | None = None,
) -> DebugResponse:
    settings = settings or get_settings()
    prompt = _analysis_prompt(context)
    with httpx.Client(timeout=_timeout(settings)) as client:
        response = client.post(
            GROQ_API_URL,
            headers=_headers(settings),
            json=_request_body(settings, prompt, streaming=False),
        )
        response.raise_for_status()

    try:
        response_data = response.json()
    except (ValueError, TypeError) as error:
        raise AIResponseValidationError("groq") from error
    return _parse_diagnosis(_extract_message_content(response_data))


async def analyze_debugging_context_stream(
    context: AssembledDebugContext,
    settings: Settings | None = None,
) -> AsyncGenerator[str, None]:
    settings = settings or get_settings()
    prompt = _analysis_prompt(context)
    content_parts: list[str] = []
    async with httpx.AsyncClient(timeout=_timeout(settings)) as client:
        async with client.stream(
            "POST",
            GROQ_API_URL,
            headers=_headers(settings),
            json=_request_body(settings, prompt, streaming=True),
        ) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if not data or data == "[DONE]":
                    continue
                try:
                    event = json.loads(data)
                    delta = event["choices"][0]["delta"].get("content", "")
                except (IndexError, KeyError, TypeError, json.JSONDecodeError) as error:
                    raise AIResponseValidationError("groq") from error
                if delta:
                    if not isinstance(delta, str):
                        raise AIResponseValidationError("groq")
                    content_parts.append(delta)

    diagnosis = _parse_diagnosis("".join(content_parts))
    yield diagnosis.model_dump_json()
