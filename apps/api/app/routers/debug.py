import asyncio
import json
import logging
import time
from collections.abc import AsyncGenerator
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from app.ai.errors import get_ai_error_detail, log_ai_failure
from app.ai.providers import analyze_debugging_context, analyze_debugging_context_stream
from app.core.auth import get_current_user
from app.core.config import get_settings
from app.core.database import get_db
from app.core.rate_limiter import check_ai_rate_limit
from app.models.user import User
from app.schemas.analytics import AnalyticsEventType
from app.schemas.context import AssembledDebugContext
from app.schemas.debug import DebugRequest, DebugResponse
from app.services.analytics import AnalyticsService
from app.services.context_assembly import ContextAssemblyService
from app.services.retrieval import DocumentRetrievalService
from app.services.storage import BaseStorageService, get_storage_service

router = APIRouter(prefix="/projects", tags=["debug"])


@router.post(
    "/{project_id}/debug",
    response_model=DebugResponse,
    dependencies=[Depends(check_ai_rate_limit)],
)
def analyze_project_debug_info(
    project_id: str,
    request: DebugRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> DebugResponse:
    """Assemble debugging context from files/inputs and analyze with AI."""
    settings = get_settings()
    context_service = ContextAssemblyService(db=db, storage=storage)
    retrieval_service = DocumentRetrievalService(db=db)

    # Assemble context (wrapped to handle exceptions via get_ai_error_detail)
    try:
        assembled_context = context_service.assemble_context(
            project_id=project_id,
            current_user=current_user,
            firmware_code=request.firmware_code,
            compiler_output=request.compiler_output,
            serial_logs=request.serial_logs,
            user_question=request.user_question,
            selected_file_ids=request.selected_file_ids,
            selected_document_ids=request.selected_document_ids,
            session_id=request.session_id,
            board_type=request.board_type,
            retrieval_service=retrieval_service,
        )
    except HTTPException:
        raise
    except Exception as e:
        log_ai_failure(
            logging.getLogger(__name__),
            "Context assembly",
            e,
            [project_id, request.user_question, request.firmware_code],
        )
        error_detail = get_ai_error_detail(e)
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error_detail,
        ) from e

    start_time = time.perf_counter()
    AnalyticsService.track_event(
        db,
        AnalyticsEventType.DEBUG_REQUEST_STARTED,
        user_id=current_user.id,
        project_id=project_id,
        session_id=request.session_id,
        metadata={
            "has_firmware_code": bool(request.firmware_code),
            "has_compiler_output": bool(request.compiler_output),
            "has_serial_logs": bool(request.serial_logs),
            "has_user_question": bool(request.user_question),
            "selected_files_count": len(request.selected_file_ids or []),
            "selected_docs_count": len(request.selected_document_ids or []),
        },
    )

    try:
        # Check feature flag for mock AI responses (dev only)
        if settings.enable_mock_ai_responses:
            from app.ai.mock_responses import get_mock_diagnosis

            diagnosis = get_mock_diagnosis(assembled_context)
        else:
            diagnosis = analyze_debugging_context(assembled_context)
        latency_ms = int((time.perf_counter() - start_time) * 1000)
        AnalyticsService.track_event(
            db,
            AnalyticsEventType.DEBUG_REQUEST_COMPLETED,
            user_id=current_user.id,
            project_id=project_id,
            session_id=request.session_id,
            success=True,
            latency_ms=latency_ms,
            metadata={
                "confidence_level": diagnosis.confidence_level,
                "code_issues_count": len(diagnosis.code_issues or []),
                "mock_response": settings.enable_mock_ai_responses,
            },
        )
        return diagnosis
    except Exception as e:
        latency_ms = int((time.perf_counter() - start_time) * 1000)
        AnalyticsService.track_event(
            db,
            AnalyticsEventType.DEBUG_REQUEST_FAILED,
            user_id=current_user.id,
            project_id=project_id,
            session_id=request.session_id,
            success=False,
            latency_ms=latency_ms,
            metadata={"error_type": type(e).__name__},
        )

        log_ai_failure(
            logging.getLogger(__name__),
            "AI analysis",
            e,
            [
                settings.groq_api_key,
                settings.gemini_api_key,
                assembled_context.user_question,
                assembled_context.firmware_code,
                assembled_context.compiler_output,
                assembled_context.serial_logs,
                *(item.content for item in assembled_context.uploaded_files),
                *(item.content for item in assembled_context.session_history),
                *(item.snippet for item in assembled_context.document_context),
            ],
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=get_ai_error_detail(e),
        ) from e


@router.post(
    "/{project_id}/debug/stream",
    dependencies=[Depends(check_ai_rate_limit)],
)
async def analyze_project_debug_info_stream(
    project_id: str,
    request: DebugRequest,
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[Session, Depends(get_db)],
    storage: Annotated[BaseStorageService, Depends(get_storage_service)] = None,  # type: ignore[assignment]
) -> StreamingResponse:
    """Assemble debugging context and analyze with AI using streaming SSE.

    Features:
    - Timeout handling (30s default from settings)
    - Client disconnect detection
    - Heartbeat/keep-alive mechanism
    - Latency metrics tracking

    Note: Accepts DebugRequest as JSON body (Phase 11.1 - SSE streaming integration)
    """
    settings = get_settings()
    stream_timeout = settings.stream_timeout_seconds or 30
    heartbeat_interval = settings.stream_heartbeat_seconds or 15

    context_service = ContextAssemblyService(db=db, storage=storage)
    retrieval_service = DocumentRetrievalService(db=db)

    start_time = time.perf_counter()
    chunks_sent = 0
    error_occurred = False
    error_message: str = ""
    error_code: str | None = None
    assembled_context: AssembledDebugContext | None = None
    context_assembly_error: str | None = None

    # Pre-assemble context to catch errors early
    try:
        assembled_context = context_service.assemble_context(
            project_id=project_id,
            current_user=current_user,
            firmware_code=request.firmware_code,
            compiler_output=request.compiler_output,
            serial_logs=request.serial_logs,
            user_question=request.user_question,
            selected_file_ids=request.selected_file_ids,
            selected_document_ids=request.selected_document_ids,
            session_id=request.session_id,
            board_type=request.board_type,
            retrieval_service=retrieval_service,
        )
    except Exception as e:
        log_ai_failure(
            logging.getLogger(__name__),
            "Context assembly",
            e,
            [project_id, request.user_question, request.firmware_code],
        )
        error_detail = get_ai_error_detail(e)
        context_assembly_error = error_detail["message"]
        error_code = error_detail["code"]

    async def event_generator() -> AsyncGenerator[str, None]:
        nonlocal chunks_sent, error_occurred, error_message, error_code
        nonlocal assembled_context, context_assembly_error
        last_heartbeat = time.perf_counter()
        pending_stream_task: asyncio.Future[str] | None = None

        def timeout_event() -> str:
            data = json.dumps(
                {"error": "Stream timeout reached", "timeout_seconds": stream_timeout}
            )
            return f"event: timeout\ndata: {data}\n\n"

        # Handle context assembly error
        if context_assembly_error:
            yield f"data: {json.dumps({'error': context_assembly_error, 'code': error_code})}\n\n"
            return
        assert assembled_context is not None

        try:
            # Check feature flag for mock AI responses (dev only)
            if settings.enable_mock_ai_responses:
                from app.ai.mock_responses import get_mock_diagnosis

                mock_diagnosis = get_mock_diagnosis(assembled_context)
                # Convert mock diagnosis to streaming chunks
                import json as json_module

                mock_text = json_module.dumps(mock_diagnosis.model_dump(), indent=2)
                # Yield in chunks to simulate streaming
                chunk_size = 100
                for i in range(0, len(mock_text), chunk_size):
                    yield f"data: {json_module.dumps({'text': mock_text[i : i + chunk_size]})}\n\n"
                    await asyncio.sleep(0.05)  # Simulate streaming delay
            else:
                # Buffering inside the provider layer enables schema validation and safe fallback.
                # Keep the SSE connection alive while the provider response is being validated.
                stream = analyze_debugging_context_stream(assembled_context)
                stream_iterator = stream.__aiter__()
                while True:
                    elapsed = time.perf_counter() - start_time
                    if elapsed > stream_timeout:
                        if pending_stream_task is not None:
                            pending_stream_task.cancel()
                            await asyncio.gather(pending_stream_task, return_exceptions=True)
                        yield timeout_event()
                        break

                    if pending_stream_task is None:
                        pending_stream_task = asyncio.ensure_future(stream_iterator.__anext__())
                    completed, _ = await asyncio.wait(
                        {pending_stream_task},
                        timeout=heartbeat_interval,
                    )
                    if not completed:
                        now = time.perf_counter()
                        if now - last_heartbeat >= heartbeat_interval:
                            yield ": heartbeat\n\n"
                            last_heartbeat = now
                        continue

                    try:
                        chunk = pending_stream_task.result()
                    except StopAsyncIteration:
                        pending_stream_task = None
                        break
                    pending_stream_task = None

                    if time.perf_counter() - start_time > stream_timeout:
                        yield timeout_event()
                        break

                    now = time.perf_counter()
                    if now - last_heartbeat >= heartbeat_interval:
                        yield ": heartbeat\n\n"
                        last_heartbeat = now

                    chunks_sent += 1
                    yield f"data: {json.dumps({'text': chunk})}\n\n"

        except asyncio.CancelledError:
            if pending_stream_task is not None and not pending_stream_task.done():
                pending_stream_task.cancel()
                await asyncio.gather(pending_stream_task, return_exceptions=True)
            error_message = "Analysis stream was cancelled."
            error_code = "AI_ANALYSIS_CANCELLED"
            error_occurred = True
            yield f"data: {json.dumps({'error': error_message, 'code': error_code})}\n\n"
        except Exception as e:
            # Safely extract context for logging, handling case where assembled_context is None
            context_for_log: list[str | None] = [
                settings.groq_api_key,
                settings.gemini_api_key,
            ]
            if assembled_context is not None:
                context_for_log.extend(
                    [
                        assembled_context.user_question,
                        assembled_context.firmware_code,
                        assembled_context.compiler_output,
                        assembled_context.serial_logs,
                        *(item.content for item in assembled_context.uploaded_files),
                        *(item.content for item in assembled_context.session_history),
                        *(item.snippet for item in assembled_context.document_context),
                    ]
                )

            log_ai_failure(
                logging.getLogger(__name__),
                "Streaming AI analysis",
                e,
                context_for_log,
            )
            detail = get_ai_error_detail(e)
            error_occurred = True
            error_message = detail["message"]
            error_code = detail["code"]
            yield f"data: {json.dumps({'error': error_message, 'code': error_code})}\n\n"
        finally:
            if pending_stream_task is not None and not pending_stream_task.done():
                pending_stream_task.cancel()
            latency_ms = int((time.perf_counter() - start_time) * 1000)

            # Track analytics event
            AnalyticsService.track_event(
                db,
                AnalyticsEventType.DEBUG_REQUEST_COMPLETED,
                user_id=current_user.id,
                project_id=project_id,
                session_id=request.session_id,
                success=not error_occurred,
                latency_ms=latency_ms,
                metadata={
                    "stream_mode": True,
                    "chunks_sent": chunks_sent,
                    "error_code": error_code,
                },
            )

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
