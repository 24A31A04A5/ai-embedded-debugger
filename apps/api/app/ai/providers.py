from __future__ import annotations

import asyncio
import logging
import random
import time
from collections.abc import AsyncGenerator

from app.ai.errors import (
    AIFallbackError,
    AIProviderError,
    AIResponseValidationError,
    classify_provider_exception,
)
from app.core.config import Settings, get_settings
from app.schemas.context import AssembledDebugContext, DocumentContext
from app.schemas.debug import DebugResponse, DocumentCitation

logger = logging.getLogger(__name__)


def _provider_model(settings: Settings, provider: str) -> str:
    return settings.groq_model if provider == "groq" else settings.gemini_model


def _has_provider_key(settings: Settings, provider: str) -> bool:
    api_key = settings.groq_api_key if provider == "groq" else settings.gemini_api_key
    return bool(api_key and api_key.strip())


def _require_provider_key(settings: Settings, provider: str) -> None:
    if not _has_provider_key(settings, provider):
        raise AIProviderError(provider, "configuration")


def _normalize_citations(
    diagnosis: DebugResponse,
    context: AssembledDebugContext,
) -> DebugResponse:
    documents = context.document_context
    if not diagnosis.datasheet_citations or not documents:
        return diagnosis.model_copy(update={"datasheet_citations": None})

    by_chunk_id = {
        document.chunk_id.casefold(): document for document in documents if document.chunk_id
    }
    by_document_id: dict[str, list[DocumentContext]] = {}
    for document in documents:
        if document.doc_id:
            by_document_id.setdefault(document.doc_id.casefold(), []).append(document)

    normalized: list[DocumentCitation] = []
    seen_sources: set[tuple[str | None, str | None]] = set()
    for citation in diagnosis.datasheet_citations:
        source = None
        if citation.chunk_id is not None:
            source = by_chunk_id.get(str(citation.chunk_id).casefold())
        if source is None and citation.document_id is not None:
            candidates = by_document_id.get(str(citation.document_id).casefold(), [])
            if len(candidates) == 1:
                source = candidates[0]
        if source is None:
            continue

        source_key = (source.doc_id, source.chunk_id)
        if source_key in seen_sources:
            continue
        seen_sources.add(source_key)
        normalized.append(
            DocumentCitation(
                chunk_id=source.chunk_id,
                document_id=source.doc_id,
                document_name=source.title or source.source or "Retrieved document",
                page_number=source.page_number,
                relevant_snippet=source.snippet,
                relevance_explanation=citation.relevance_explanation,
            )
        )

    return diagnosis.model_copy(update={"datasheet_citations": normalized or None})


def _retry_delay(settings: Settings, attempt: int) -> float:
    exponential = settings.ai_retry_base_delay_seconds * (2**attempt)
    jittered = float(exponential * (0.75 + 0.5 * random.random()))
    return float(min(settings.ai_retry_max_delay_seconds, jittered))


def _analyze_with_provider(
    provider: str,
    context: AssembledDebugContext,
    settings: Settings,
) -> DebugResponse:
    _require_provider_key(settings, provider)
    logger.info(
        "AI analysis provider selected: %s (%s)",
        provider,
        _provider_model(settings, provider),
    )

    if provider == "groq":
        from app.ai.groq import analyze_debugging_context as analyze_with_groq

        return analyze_with_groq(context, settings)

    from app.ai.gemini import analyze_debugging_context as analyze_with_gemini

    return analyze_with_gemini(context, settings=settings)


def _analyze_with_retries(
    provider: str,
    context: AssembledDebugContext,
    settings: Settings,
) -> DebugResponse:
    for attempt in range(settings.ai_provider_max_retries + 1):
        try:
            return _analyze_with_provider(provider, context, settings)
        except AIResponseValidationError:
            raise
        except Exception as error:
            normalized = classify_provider_exception(provider, error)
            if not normalized.retryable or attempt >= settings.ai_provider_max_retries:
                raise normalized from error
            delay = _retry_delay(settings, attempt)
            logger.warning(
                "Transient AI provider failure: provider=%s category=%s retry=%s/%s",
                provider,
                normalized.category,
                attempt + 1,
                settings.ai_provider_max_retries,
            )
            time.sleep(delay)

    raise RuntimeError("AI provider retry loop ended unexpectedly")


def _can_fallback(
    settings: Settings,
    primary: str,
    primary_error: AIProviderError,
) -> str | None:
    fallback = settings.ai_fallback_provider
    if not fallback or fallback == primary:
        return None
    if not (primary_error.retryable or primary_error.category == "configuration"):
        return None
    if not _has_provider_key(settings, fallback):
        logger.warning(
            "Cannot fall back from AI provider %s to %s: fallback provider lacks credentials.",
            primary,
            fallback,
        )
        return None
    return fallback


def analyze_debugging_context(
    context: AssembledDebugContext,
    settings: Settings | None = None,
) -> DebugResponse:
    settings = settings or get_settings()
    primary = settings.ai_provider
    try:
        diagnosis = _analyze_with_retries(primary, context, settings)
    except AIProviderError as primary_error:
        fallback = _can_fallback(settings, primary, primary_error)
        if not fallback:
            raise
        logger.warning(
            "Falling back from AI provider %s to %s after failure category=%s",
            primary,
            fallback,
            primary_error.category,
        )
        try:
            diagnosis = _analyze_with_retries(fallback, context, settings)
        except AIProviderError as fallback_error:
            raise AIFallbackError(primary_error, fallback_error) from fallback_error

    return _normalize_citations(diagnosis, context)


async def _stream_with_provider(
    provider: str,
    context: AssembledDebugContext,
    settings: Settings,
) -> str:
    _require_provider_key(settings, provider)
    logger.info(
        "AI streaming provider selected: %s (%s)",
        provider,
        _provider_model(settings, provider),
    )
    chunks: list[str] = []
    if provider == "groq":
        from app.ai.groq import analyze_debugging_context_stream as stream_with_groq

        stream = stream_with_groq(context, settings)
    else:
        from app.ai.gemini import analyze_debugging_context_stream as stream_with_gemini

        stream = stream_with_gemini(context, settings=settings)

    async for chunk in stream:
        chunks.append(chunk)
    return "".join(chunks)


async def _stream_with_retries(
    provider: str,
    context: AssembledDebugContext,
    settings: Settings,
) -> str:
    for attempt in range(settings.ai_provider_max_retries + 1):
        try:
            return await _stream_with_provider(provider, context, settings)
        except AIResponseValidationError:
            raise
        except Exception as error:
            normalized = classify_provider_exception(provider, error)
            if not normalized.retryable or attempt >= settings.ai_provider_max_retries:
                raise normalized from error
            delay = _retry_delay(settings, attempt)
            logger.warning(
                "Transient AI stream failure: provider=%s category=%s retry=%s/%s",
                provider,
                normalized.category,
                attempt + 1,
                settings.ai_provider_max_retries,
            )
            await asyncio.sleep(delay)

    raise RuntimeError("AI streaming retry loop ended unexpectedly")


async def analyze_debugging_context_stream(
    context: AssembledDebugContext,
    settings: Settings | None = None,
) -> AsyncGenerator[str, None]:
    """Validate a complete provider response before exposing SSE text or falling back."""
    settings = settings or get_settings()
    primary = settings.ai_provider
    response_provider: str = primary
    try:
        raw_response = await _stream_with_retries(primary, context, settings)
    except AIProviderError as primary_error:
        fallback = _can_fallback(settings, primary, primary_error)
        if not fallback:
            raise
        logger.warning(
            "Falling back from AI stream provider %s to %s after failure category=%s",
            primary,
            fallback,
            primary_error.category,
        )
        try:
            response_provider = fallback
            raw_response = await _stream_with_retries(fallback, context, settings)
        except AIProviderError as fallback_error:
            raise AIFallbackError(primary_error, fallback_error) from fallback_error

    try:
        import json

        from pydantic import TypeAdapter, ValidationError

        diagnosis = TypeAdapter(DebugResponse).validate_python(json.loads(raw_response))
    except (ValueError, ValidationError, TypeError) as error:
        raise AIResponseValidationError(response_provider) from error

    validated = _normalize_citations(diagnosis, context).model_dump_json()
    for index in range(0, len(validated), 100):
        yield validated[index : index + 100]
