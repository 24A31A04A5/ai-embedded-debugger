from __future__ import annotations

from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field


class ProjectContext(BaseModel):
    """Project-level metadata included in context."""

    project_id: UUID
    project_name: str
    description: str | None = None


class SessionHistoryItem(BaseModel):
    """Prior session interaction summary/snippet for context."""

    session_id: UUID
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime | None = None


class UploadedFileContext(BaseModel):
    """Metadata and content for an uploaded project file included in context."""

    file_id: UUID
    filename: str
    file_type: Literal["code", "log"]
    size_bytes: int
    content: str
    is_truncated: bool = False
    original_length: int = 0
    truncated_length: int = 0


class DocumentContext(BaseModel):
    """Retrieved document chunk context for grounded embedded debugging.

    Phase 5.3: Extended with embedded-specific technical traceability fields so
    register, pinout, and specification chunks carry their classification into
    the Gemini prompt without inventing additional context.
    """

    doc_id: str | None = None
    title: str | None = None
    snippet: str
    source: str | None = None
    score: float | None = None
    chunk_id: str | None = None
    page_number: int | None = None
    chunk_index: int | None = None

    # Phase 5.3 — embedded source traceability
    content_type: str | None = (
        None  # register_description | table_or_specification | pin_configuration | text
    )
    section: str | None = None  # section heading from the source document
    metadata_json: dict[str, Any] | None = None  # full chunk metadata passthrough


class AssembledDebugContext(BaseModel):
    """Complete, structured context assembled for the AI debugging pipeline."""

    project: ProjectContext
    user_question: str | None = None
    firmware_code: str = ""
    compiler_output: str = ""
    serial_logs: str = ""
    uploaded_files: list[UploadedFileContext] = Field(default_factory=list)
    session_history: list[SessionHistoryItem] = Field(default_factory=list)
    document_context: list[DocumentContext] = Field(default_factory=list)
    board_type: str | None = Field(
        default=None,
        description="Target board type for board-specific AI guidance and default baud rates.",
    )
    is_truncated: bool = False
    truncation_notes: list[str] = Field(default_factory=list)

    model_config = ConfigDict(extra="ignore")

    def format_prompt(self) -> str:
        """Render the assembled context into a clean, modular prompt string."""
        sections: list[str] = []

        # Project metadata
        proj_info = f"Project: {self.project.project_name} (ID: {self.project.project_id})"
        if self.project.description:
            proj_info += f"\nDescription: {self.project.description}"
        sections.append(f"<project_context>\n{proj_info}\n</project_context>")

        # User question / prompt
        if self.user_question and self.user_question.strip():
            sections.append(f"<user_question>\n{self.user_question.strip()}\n</user_question>")

        # Firmware source code
        if self.firmware_code.strip():
            sections.append(f"<firmware_code>\n{self.firmware_code.strip()}\n</firmware_code>")

        # Compiler output
        if self.compiler_output.strip():
            sections.append(
                f"<compiler_output>\n{self.compiler_output.strip()}\n</compiler_output>"
            )

        # Serial / runtime logs
        if self.serial_logs.strip():
            sections.append(f"<serial_logs>\n{self.serial_logs.strip()}\n</serial_logs>")

        # Uploaded project files
        if self.uploaded_files:
            file_blocks: list[str] = []
            for f in self.uploaded_files:
                trunc_note = (
                    f" [TRUNCATED from {f.original_length} chars]" if f.is_truncated else ""
                )
                file_blocks.append(
                    f'<file id="{f.file_id}" name="{f.filename}" '
                    f'type="{f.file_type}"{trunc_note}>\n{f.content}\n</file>'
                )
            sections.append("<uploaded_files>\n" + "\n".join(file_blocks) + "\n</uploaded_files>")

        # Session history (prior conversation context)
        if self.session_history:
            history_blocks: list[str] = []
            for item in self.session_history:
                history_blocks.append(f"[{item.role.upper()}]: {item.content}")
            sections.append(
                "<session_history>\n" + "\n\n".join(history_blocks) + "\n</session_history>"
            )

        # Retrieved datasheet & document context (RAG)
        # Phase 5.3: Emit embedded-specific source annotations (source_type, section)
        # so Gemini can produce grounded citations with precise technical traceability.
        if self.document_context:
            doc_blocks: list[str] = []
            for doc in self.document_context:
                attrs: list[str] = []
                if doc.chunk_id:
                    attrs.append(f'chunk_id="{doc.chunk_id}"')
                if doc.doc_id:
                    attrs.append(f'doc_id="{doc.doc_id}"')
                doc_name = doc.title or doc.source
                if doc_name:
                    attrs.append(f'document="{doc_name}"')
                if doc.page_number is not None:
                    attrs.append(f'page="{doc.page_number}"')
                if doc.chunk_index is not None:
                    attrs.append(f'chunk_index="{doc.chunk_index}"')
                if doc.score is not None:
                    attrs.append(f'similarity="{doc.score:.2f}"')
                # Phase 5.3 — embedded source type and section
                if doc.content_type:
                    attrs.append(f'source_type="{doc.content_type}"')
                if doc.section:
                    attrs.append(f'section="{doc.section}"')
                attr_str = " " + " ".join(attrs) if attrs else ""
                doc_blocks.append(f"<document_chunk{attr_str}>\n{doc.snippet}\n</document_chunk>")
            sections.append(
                "<retrieved_datasheets_and_documents>\n"
                + "\n".join(doc_blocks)
                + "\n</retrieved_datasheets_and_documents>"
            )

        # Truncation notices
        if self.is_truncated and self.truncation_notes:
            notes_str = "\n".join(f"- {note}" for note in self.truncation_notes)
            sections.append(
                "<context_limits_notice>\nWarning: Some context items were truncated to fit "
                f"budget:\n{notes_str}\n</context_limits_notice>"
            )

        return "\n\n".join(sections)
