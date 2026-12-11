from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, Field, model_validator

MAX_VERIFY_FILE_CHARS = 256_000
MAX_VERIFY_EXTRA_FILES = 10
MAX_VERIFY_TOTAL_BYTES = 512_000


class VerifyFileInput(BaseModel):
    """Additional workspace file included during compilation verification."""

    filename: str = Field(..., min_length=1, max_length=128)
    content: str = Field(..., max_length=MAX_VERIFY_FILE_CHARS)


class VerifyCompileRequest(BaseModel):
    """Request payload for real toolchain source verification."""

    board_type: str = Field(..., min_length=1, max_length=64)
    filename: str = Field(..., min_length=1, max_length=128)
    content: str = Field(..., max_length=MAX_VERIFY_FILE_CHARS)
    files: list[VerifyFileInput] = Field(default_factory=list, max_length=MAX_VERIFY_EXTRA_FILES)

    @model_validator(mode="after")
    def validate_total_payload_size(self) -> VerifyCompileRequest:
        total_bytes = len(self.content.encode("utf-8", errors="ignore"))
        for extra in self.files:
            total_bytes += len(extra.content.encode("utf-8", errors="ignore"))
        if total_bytes > MAX_VERIFY_TOTAL_BYTES:
            raise ValueError(
                f"Combined verification payload exceeds {MAX_VERIFY_TOTAL_BYTES} bytes."
            )
        return self


class CompilerDiagnosticItem(BaseModel):
    """Normalized compiler diagnostic entry."""

    file: str
    line: int | None = None
    column: int | None = None
    severity: Literal["error", "warning", "note", "info"] = "error"
    message: str


class VerifyCompileResponse(BaseModel):
    """Response payload from real compiler verification."""

    available: bool
    supported: bool
    success: bool
    board_type: str
    fqbn: str | None = None
    toolchain: str | None = None
    compiler_output: str
    diagnostics: list[CompilerDiagnosticItem] = Field(default_factory=list)
    duration_ms: int = 0
    program_bytes: int | None = None
    ram_bytes: int | None = None
    unavailable_reason: str | None = None


class BoardVerifyCapability(BaseModel):
    """Toolchain availability status for a single target board."""

    board_type: str
    supported: bool
    fqbn: str | None = None
    toolchain: str | None = None
    reason: str | None = None


class VerifyCapabilitiesResponse(BaseModel):
    """Server-detected compiler toolchain capabilities."""

    arduino_cli_found: bool
    installed_cores: list[str] = Field(default_factory=list)
    boards: list[BoardVerifyCapability] = Field(default_factory=list)
