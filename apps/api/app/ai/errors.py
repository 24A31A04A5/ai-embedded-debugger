from __future__ import annotations

import logging
from collections.abc import Iterable
from typing import TypedDict

import httpx

from app.core.security import sanitize_secrets


class AIErrorDetail(TypedDict):
    code: str
    message: str
    retryable: bool


class AIProviderError(RuntimeError):
    def __init__(
        self,
        provider: str,
        category: str,
        *,
        status_code: int | None = None,
        retryable: bool = False,
    ) -> None:
        self.provider = provider
        self.category = category
        self.status_code = status_code
        self.retryable = retryable
        super().__init__(f"{provider} provider failure ({category})")


class AIResponseValidationError(ValueError):
    def __init__(self, provider: str, message: str | None = None) -> None:
        self.provider = provider
        super().__init__(
            message or f"{provider} returned a response that failed diagnosis validation"
        )


class AIFallbackError(RuntimeError):
    def __init__(
        self,
        primary_error: AIProviderError,
        fallback_error: AIProviderError,
    ) -> None:
        self.primary_error = primary_error
        self.fallback_error = fallback_error
        self.retryable = fallback_error.retryable
        super().__init__(
            "Primary AI provider and configured fallback both failed "
            f"({primary_error.category}; {fallback_error.category})"
        )


def classify_provider_exception(provider: str, error: Exception) -> AIProviderError:
    if isinstance(error, AIProviderError):
        return error

    if isinstance(error, AIResponseValidationError):
        return AIProviderError(provider, "invalid_response")

    if isinstance(
        error,
        (
            httpx.TimeoutException,
            httpx.NetworkError,
            httpx.RemoteProtocolError,
            TimeoutError,
            ConnectionError,
        ),
    ):
        return AIProviderError(provider, "temporary_network", retryable=True)

    response = getattr(error, "response", None)
    raw_status = (
        getattr(error, "status_code", None)
        or getattr(response, "status_code", None)
        or getattr(error, "code", None)
        or getattr(error, "status", None)
    )
    if isinstance(raw_status, int):
        status_code: int | None = raw_status
    elif isinstance(raw_status, str):
        try:
            status_code = int(raw_status)
        except ValueError:
            status_code = None
    else:
        status_code = None
    status_label = str(raw_status).upper()

    if status_code in (401, 403) or status_label in ("UNAUTHENTICATED", "PERMISSION_DENIED"):
        return AIProviderError(provider, "authentication", status_code=status_code)
    if status_code == 404:
        return AIProviderError(provider, "model_unavailable", status_code=status_code)
    if status_code == 429 or status_label in ("RESOURCE_EXHAUSTED", "TOO_MANY_REQUESTS"):
        return AIProviderError(
            provider,
            "rate_limited",
            status_code=status_code,
            retryable=True,
        )
    if status_code in (502, 503, 504) or status_label in ("UNAVAILABLE", "DEADLINE_EXCEEDED"):
        return AIProviderError(
            provider,
            "temporary_network" if status_label == "DEADLINE_EXCEEDED" else "upstream_unavailable",
            status_code=status_code,
            retryable=True,
        )
    if status_code == 500:
        return AIProviderError(provider, "upstream_error", status_code=status_code, retryable=True)
    if status_code in (400, 422):
        return AIProviderError(provider, "invalid_request", status_code=status_code)

    return AIProviderError(provider, "provider_error", status_code=status_code)


def get_ai_error_detail(error: Exception) -> AIErrorDetail:
    """Map provider failures to safe, actionable client-facing categories."""
    if isinstance(error, AIFallbackError):
        return {
            "code": "AI_PROVIDERS_FAILED",
            "message": (
                "The primary AI provider and its configured fallback both failed. "
                "Check provider access or retry shortly."
            ),
            "retryable": error.retryable,
        }

    if isinstance(error, AIResponseValidationError):
        return {
            "code": "AI_RESPONSE_INVALID",
            "message": (
                "The AI provider returned a diagnosis that did not match the required schema."
            ),
            "retryable": False,
        }

    if isinstance(error, AIProviderError):
        if error.category == "authentication":
            return {
                "code": "AI_AUTHENTICATION_FAILED",
                "message": (
                    "AI provider authentication failed. Verify the configured provider API key."
                ),
                "retryable": False,
            }
        if error.category == "model_unavailable":
            return {
                "code": "AI_MODEL_UNAVAILABLE",
                "message": (
                    "The configured AI model is unavailable for this account. "
                    "Verify the model name and account access."
                ),
                "retryable": False,
            }
        if error.category == "rate_limited":
            return {
                "code": "AI_RATE_LIMITED",
                "message": "The AI provider rate limit was reached. Wait briefly, then retry.",
                "retryable": True,
            }
        if error.category in ("upstream_unavailable", "temporary_network"):
            return {
                "code": "AI_PROVIDER_UNAVAILABLE",
                "message": "The AI provider is temporarily unavailable. Please retry.",
                "retryable": True,
            }
        if error.category == "upstream_error":
            return {
                "code": "AI_PROVIDER_ERROR",
                "message": "The AI provider returned an internal error. Please retry.",
                "retryable": True,
            }
        if error.category == "invalid_request":
            return {
                "code": "AI_INVALID_REQUEST",
                "message": (
                    "The AI provider rejected the request. Check the configured model "
                    "and request format."
                ),
                "retryable": False,
            }
        if error.category == "configuration":
            return {
                "code": "AI_PROVIDER_CONFIGURATION_ERROR",
                "message": "The configured AI provider is missing required configuration.",
                "retryable": False,
            }
        if error.category == "invalid_response":
            return {
                "code": "AI_RESPONSE_INVALID",
                "message": (
                    "The AI provider returned a diagnosis that did not match the required schema."
                ),
                "retryable": False,
            }

    message = str(error).lower()
    if "model not found" in message or "model unavailable" in message:
        return {
            "code": "AI_MODEL_UNAVAILABLE",
            "message": (
                "The configured AI model is unavailable for this account. "
                "Verify the model name and account access."
            ),
            "retryable": False,
        }
    if any(term in message for term in ("timeout", "timed out", "unavailable")):
        return {
            "code": "AI_PROVIDER_UNAVAILABLE",
            "message": "The AI provider is temporarily unavailable. Please retry.",
            "retryable": True,
        }

    legacy = classify_provider_exception("ai", error)
    if legacy.category == "authentication":
        return {
            "code": "AI_AUTHENTICATION_FAILED",
            "message": "AI provider authentication failed. Verify the configured provider API key.",
            "retryable": False,
        }
    if legacy.category == "model_unavailable":
        return {
            "code": "AI_MODEL_UNAVAILABLE",
            "message": "The configured AI model is unavailable for this account.",
            "retryable": False,
        }
    if legacy.category == "rate_limited":
        return {
            "code": "AI_RATE_LIMITED",
            "message": "The AI provider rate limit was reached. Wait briefly, then retry.",
            "retryable": True,
        }
    if legacy.retryable:
        return {
            "code": "AI_PROVIDER_UNAVAILABLE",
            "message": "The AI provider is temporarily unavailable. Please retry.",
            "retryable": True,
        }
    return {
        "code": "AI_ANALYSIS_FAILED",
        "message": "AI analysis failed unexpectedly. Retry, and contact support if it continues.",
        "retryable": False,
    }


def _provider_response_diagnostic(error: BaseException) -> str | None:
    response = getattr(error, "response", None)
    if not isinstance(response, httpx.Response):
        return None

    try:
        payload = response.json()
    except (ValueError, TypeError):
        return None
    if not isinstance(payload, dict):
        return None

    detail = payload.get("error")
    if not isinstance(detail, dict):
        return None

    fields = ("code", "type", "param", "message")
    parts = [
        f"{field}={str(detail[field])[:500]}"
        for field in fields
        if isinstance(detail.get(field), (str, int, float))
    ]
    return ", ".join(parts) if parts else None


def log_ai_failure(
    logger: logging.Logger,
    operation: str,
    error: Exception,
    sensitive_values: Iterable[str | None] = (),
) -> None:
    """Log provider details while removing credentials and user-supplied context."""
    errors: list[BaseException] = [error]
    if isinstance(error, AIFallbackError):
        errors.extend([error.primary_error, error.fallback_error])

    diagnostics: list[str] = []
    seen: set[int] = set()
    for current in errors:
        current_exception: BaseException | None = current
        while current_exception is not None and id(current_exception) not in seen:
            seen.add(id(current_exception))
            diagnostics.append(
                f"{type(current_exception).__name__}: {sanitize_secrets(str(current_exception))}"
            )
            response_diagnostic = _provider_response_diagnostic(current_exception)
            if response_diagnostic:
                diagnostics.append("provider_response: " + sanitize_secrets(response_diagnostic))
            current_exception = current_exception.__cause__
    diagnostic = " <- ".join(diagnostics)
    for value in sorted(
        {value for value in sensitive_values if isinstance(value, str) and value},
        key=len,
        reverse=True,
    ):
        diagnostic = diagnostic.replace(value, "[REDACTED_CONTEXT]")

    logger.error("%s failed [%s]: %s", operation, type(error).__name__, diagnostic)
