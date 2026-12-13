from __future__ import annotations

import json
import os
import re
import shutil
import signal
import subprocess
import tempfile
import threading
import time
from dataclasses import dataclass
from pathlib import Path

from app.core.config import get_settings
from app.core.security import sanitize_filename
from app.schemas.verify import (
    BoardVerifyCapability,
    CompilerDiagnosticItem,
    VerifyCapabilitiesResponse,
    VerifyCompileRequest,
    VerifyCompileResponse,
)

C_CPP_EXTENSIONS = {".c", ".cpp", ".cc", ".cxx", ".h", ".hpp"}
ARDUINO_EXTENSIONS = {".ino"}
SUPPORTED_VERIFY_EXTENSIONS = ARDUINO_EXTENSIONS | C_CPP_EXTENSIONS

DEFAULT_ARDUINO_CLI_PATHS = (
    Path(r"C:\Program Files\Arduino IDE\resources\app\lib\backend\resources\arduino-cli.exe"),
    Path("/usr/local/bin/arduino-cli"),
    Path("/usr/bin/arduino-cli"),
)

DIAGNOSTIC_LINE_RE = re.compile(
    r"^(.+?):(\d+):(?:(\d+):)?\s*(fatal error|error|warning|note):\s*(.+)$",
    re.IGNORECASE,
)
INCLUDE_TARGET_RE = re.compile(r'^\s*#\s*include\s*([<"])([^>"]+)[>"]', re.MULTILINE)
EMBED_DIRECTIVE_RE = re.compile(r"^\s*#\s*embed\b", re.MULTILINE)

MAX_CONCURRENT_VERIFY_JOBS = 2
_VERIFY_SEMAPHORE = threading.BoundedSemaphore(MAX_CONCURRENT_VERIFY_JOBS)

_SAFE_SUBPROCESS_ENV_KEYS = (
    "PATH",
    "SystemRoot",
    "WINDIR",
    "COMSPEC",
    "PATHEXT",
    "HOME",
    "USERPROFILE",
    "LOCALAPPDATA",
    "APPDATA",
    "TMP",
    "TEMP",
    "TMPDIR",
)


class CompilerBusyError(RuntimeError):
    """Raised when concurrent verification job limit is reached."""


class UnsafeSourceError(ValueError):
    """Raised when submitted source includes disallowed filesystem directives."""


def is_verify_enabled_for_environment() -> tuple[bool, str | None]:
    """Fail closed in production unless isolated sandbox compilation is explicitly enabled."""
    settings = get_settings()
    if (
        settings.app_env.strip().lower() == "production"
        and not settings.enable_remote_compiler_verify
    ):
        return (
            False,
            "Remote compilation is disabled in production unless isolated compile sandboxing is "
            "enabled.",
        )
    return True, None


def _sanitized_subprocess_env() -> dict[str, str]:
    """Construct a minimal environment stripping backend API keys and DB credentials."""
    env: dict[str, str] = {}
    for key in _SAFE_SUBPROCESS_ENV_KEYS:
        val = os.environ.get(key)
        if val is not None:
            env[key] = val
    return env


def _terminate_process_tree(proc: subprocess.Popen[str]) -> None:
    """Best-effort termination of compiler subprocess and any spawned children."""
    try:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                capture_output=True,
                timeout=5,
                check=False,
                env=_sanitized_subprocess_env(),
            )
        else:
            os.killpg(proc.pid, signal.SIGKILL)
    except Exception:
        pass
    try:
        proc.kill()
    except Exception:
        pass
    try:
        proc.communicate(timeout=5)
    except Exception:
        pass


def _run_isolated_subprocess(
    cmd: list[str],
    *,
    timeout: int,
) -> subprocess.CompletedProcess[str]:
    """Execute a fixed argument list with stripped env, shell=False, and tree cleanup."""
    popen_kwargs: dict[str, object] = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.PIPE,
        "text": True,
        "shell": False,
        "env": _sanitized_subprocess_env(),
    }
    if os.name == "nt":
        popen_kwargs["creationflags"] = getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
    else:
        popen_kwargs["start_new_session"] = True

    proc = subprocess.Popen(cmd, **popen_kwargs)  # type: ignore[call-overload]
    try:
        stdout, stderr = proc.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        _terminate_process_tree(proc)
        raise

    return subprocess.CompletedProcess(
        args=cmd,
        returncode=proc.returncode,
        stdout=stdout or "",
        stderr=stderr or "",
    )


def _find_disallowed_directive(filename: str, content: str) -> str | None:
    """Reject preprocessor directives that attempt arbitrary host file reads."""
    if "\x00" in content:
        return f"Null byte rejected in '{filename}'."
    if EMBED_DIRECTIVE_RE.search(content):
        return f"#embed directive is disallowed in '{filename}'."
    for match in INCLUDE_TARGET_RE.finditer(content):
        target = match.group(2).strip()
        if not target:
            continue
        if target.startswith(("/", "\\")) or re.match(r"^[A-Za-z]:", target):
            return f"Absolute #include path '{target}' is disallowed in '{filename}'."
        parts = re.split(r"[/\\]+", target)
        if ".." in parts:
            return f"Parent-directory #include traversal '{target}' is disallowed in '{filename}'."
    return None


@dataclass(frozen=True)
class BoardTarget:
    board_type: str
    core_id: str
    fqbn: str
    gcc_c_patterns: tuple[str, ...]
    gcc_cpp_patterns: tuple[str, ...]


BOARD_TARGETS: dict[str, BoardTarget] = {
    "arduino-uno": BoardTarget(
        board_type="arduino-uno",
        core_id="arduino:avr",
        fqbn="arduino:avr:uno",
        gcc_c_patterns=("avr-gcc.exe", "avr-gcc"),
        gcc_cpp_patterns=("avr-g++.exe", "avr-g++"),
    ),
    "arduino-mega": BoardTarget(
        board_type="arduino-mega",
        core_id="arduino:avr",
        fqbn="arduino:avr:mega",
        gcc_c_patterns=("avr-gcc.exe", "avr-gcc"),
        gcc_cpp_patterns=("avr-g++.exe", "avr-g++"),
    ),
    "esp32": BoardTarget(
        board_type="esp32",
        core_id="esp32:esp32",
        fqbn="esp32:esp32:esp32",
        gcc_c_patterns=(
            "xtensa-esp-elf-gcc.exe",
            "xtensa-esp32-elf-gcc.exe",
            "xtensa-esp-elf-gcc",
            "xtensa-esp32-elf-gcc",
        ),
        gcc_cpp_patterns=(
            "xtensa-esp-elf-g++.exe",
            "xtensa-esp32-elf-g++.exe",
            "xtensa-esp-elf-g++",
            "xtensa-esp32-elf-g++",
        ),
    ),
}

UNSUPPORTED_BOARD_REASONS: dict[str, str] = {
    "esp8266": "ESP8266 core is not installed on this server.",
    "stm32": "STM32 core / arm-none-eabi-gcc toolchain is not installed on this server.",
    "raspberry-pi-pico": "Raspberry Pi Pico RP2040 core is not installed on this server.",
    "teensy": "Teensy toolchain is not installed on this server.",
    "arduino-nano33": "Arduino SAMD / mbed core is not installed on this server.",
    "custom": "Custom board targets do not map to an installed compiler profile.",
}


def find_arduino_cli() -> str | None:
    """Locate arduino-cli executable if installed on the host."""
    env_path = os.environ.get("ARDUINO_CLI_PATH", "").strip()
    if env_path:
        resolved = Path(env_path).resolve()
        if resolved.is_file():
            return str(resolved)

    which_path = shutil.which("arduino-cli")
    if which_path:
        return str(Path(which_path).resolve())

    for candidate in DEFAULT_ARDUINO_CLI_PATHS:
        if candidate.is_file():
            return str(candidate.resolve())
    return None


def list_installed_cores(arduino_cli: str | None = None) -> set[str]:
    """Query arduino-cli for installed board cores (e.g. arduino:avr, esp32:esp32)."""
    cli = arduino_cli or find_arduino_cli()
    if not cli:
        return set()
    try:
        proc = _run_isolated_subprocess(
            [cli, "core", "list", "--format", "json"],
            timeout=30,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return set()
        payload = json.loads(proc.stdout)
        platforms = payload.get("platforms", []) if isinstance(payload, dict) else []
        cores: set[str] = set()
        for item in platforms:
            if isinstance(item, dict) and isinstance(item.get("id"), str):
                cores.add(item["id"])
        return cores
    except Exception:
        return set()


def find_board_gcc(target: BoardTarget, is_cpp: bool) -> str | None:
    """Locate the installed cross-compiler GCC/G++ binary for a board target."""
    patterns = target.gcc_cpp_patterns if is_cpp else target.gcc_c_patterns
    for name in patterns:
        on_path = shutil.which(name)
        if on_path:
            return on_path

    package_root = Path.home() / "AppData" / "Local" / "Arduino15" / "packages"
    if not package_root.is_dir():
        package_root = Path.home() / ".arduino15" / "packages"
    vendor = target.core_id.split(":", 1)[0]
    tools_dir = package_root / vendor / "tools"
    if tools_dir.is_dir():
        for exe_name in patterns:
            matches = sorted(tools_dir.rglob(exe_name), reverse=True)
            if matches:
                return str(matches[0])
    return None


def get_verify_capabilities() -> VerifyCapabilitiesResponse:
    """Inspect host compiler tools and return per-board verification support."""
    env_enabled, env_reason = is_verify_enabled_for_environment()
    if not env_enabled:
        disabled_boards = [
            BoardVerifyCapability(
                board_type=board_type,
                supported=False,
                fqbn=target.fqbn,
                toolchain=None,
                reason=env_reason,
            )
            for board_type, target in BOARD_TARGETS.items()
        ]
        for board_type, unsupported_reason in UNSUPPORTED_BOARD_REASONS.items():
            disabled_boards.append(
                BoardVerifyCapability(
                    board_type=board_type,
                    supported=False,
                    fqbn=None,
                    toolchain=None,
                    reason=env_reason or unsupported_reason,
                )
            )
        return VerifyCapabilitiesResponse(
            arduino_cli_found=False,
            installed_cores=[],
            boards=disabled_boards,
        )

    cli = find_arduino_cli()
    cores = list_installed_cores(cli)
    boards: list[BoardVerifyCapability] = []

    for board_type, target in BOARD_TARGETS.items():
        has_core = bool(cli and target.core_id in cores)
        has_gcc = find_board_gcc(target, is_cpp=False) is not None
        supported = has_core or has_gcc
        reason: str | None = None
        if not supported:
            reason = (
                f"Neither {target.core_id} core for arduino-cli nor {target.board_type} GCC was "
                "found."
            )
        toolchain = "arduino-cli" if has_core else ("gcc" if has_gcc else None)
        boards.append(
            BoardVerifyCapability(
                board_type=board_type,
                supported=supported,
                fqbn=target.fqbn,
                toolchain=toolchain,
                reason=reason,
            )
        )

    for board_type, reason in UNSUPPORTED_BOARD_REASONS.items():
        boards.append(
            BoardVerifyCapability(
                board_type=board_type,
                supported=False,
                fqbn=None,
                toolchain=None,
                reason=reason,
            )
        )

    return VerifyCapabilitiesResponse(
        arduino_cli_found=cli is not None,
        installed_cores=sorted(cores),
        boards=boards,
    )


def _normalize_severity(raw: str) -> str:
    lowered = raw.strip().lower()
    if lowered in ("fatal error", "error"):
        return "error"
    if lowered == "warning":
        return "warning"
    if lowered == "note":
        return "note"
    return "info"


def _clean_diag_filename(raw_file: str, file_aliases: dict[str, str], default_file: str) -> str:
    if not raw_file:
        return default_file
    name = Path(raw_file).name
    return file_aliases.get(name, name or default_file)


def _parse_text_diagnostics(
    text: str,
    file_aliases: dict[str, str],
    default_file: str,
) -> list[CompilerDiagnosticItem]:
    diagnostics: list[CompilerDiagnosticItem] = []
    seen: set[tuple[str, int | None, int | None, str, str]] = set()
    for line in text.splitlines():
        match = DIAGNOSTIC_LINE_RE.match(line.strip())
        if not match:
            continue
        raw_file, line_str, col_str, severity_raw, msg = match.groups()
        clean_file = _clean_diag_filename(raw_file, file_aliases, default_file)
        line_num = int(line_str) if line_str else None
        col_num = int(col_str) if col_str else None
        sev = _normalize_severity(severity_raw)
        clean_msg = msg.strip()
        key = (clean_file, line_num, col_num, sev, clean_msg)
        if key not in seen:
            seen.add(key)
            diagnostics.append(
                CompilerDiagnosticItem(
                    file=clean_file,
                    line=line_num,
                    column=col_num,
                    severity=sev,  # type: ignore[arg-type]
                    message=clean_msg,
                )
            )
    return diagnostics


def _looks_like_arduino_sketch(filename: str, content: str, extra_files: list[str]) -> bool:
    if Path(filename).suffix.lower() == ".ino":
        return True
    if any(Path(name).suffix.lower() == ".ino" for name in extra_files):
        return True
    if re.search(r"#\s*include\s*<Arduino\.h>", content):
        return True
    if re.search(r"\bvoid\s+(setup|loop)\s*\(", content) and not re.search(
        r"\b(int|void)\s+main\s*\(", content
    ):
        return True
    return False


def _truncate_output(output: str, limit: int = 32000) -> str:
    if len(output) <= limit:
        return output
    return output[:limit] + "\n... [compiler output truncated]"


def verify_source_code(request: VerifyCompileRequest) -> VerifyCompileResponse:
    """Compile or syntax-check submitted source files using an installed host toolchain."""
    board_key = request.board_type.strip().lower()
    safe_primary = Path(sanitize_filename(request.filename, default="sketch.ino")).name
    ext = Path(safe_primary).suffix.lower()

    env_enabled, env_reason = is_verify_enabled_for_environment()
    if not env_enabled:
        return VerifyCompileResponse(
            available=False,
            supported=False,
            success=False,
            board_type=board_key,
            compiler_output=env_reason or "Compiler verification disabled.",
            unavailable_reason=env_reason or "Compiler verification disabled.",
        )

    if ext not in SUPPORTED_VERIFY_EXTENSIONS:
        reason = (
            f"Verification unavailable for '{ext or 'unknown'}' files. "
            "Supported source types: .ino, .c, .cpp, .cc, .cxx, .h, .hpp."
        )
        return VerifyCompileResponse(
            available=False,
            supported=False,
            success=False,
            board_type=board_key,
            compiler_output=reason,
            unavailable_reason=reason,
        )

    target = BOARD_TARGETS.get(board_key)
    if target is None:
        reason = UNSUPPORTED_BOARD_REASONS.get(
            board_key,
            f"Verification is not available for board '{request.board_type}'. Installed targets: "
            "arduino-uno, arduino-mega, esp32.",
        )
        return VerifyCompileResponse(
            available=False,
            supported=False,
            success=False,
            board_type=board_key,
            compiler_output=reason,
            unavailable_reason=reason,
        )

    # Validate preprocessor directives prior to any temporary disk write or compiler launch
    directive_err = _find_disallowed_directive(safe_primary, request.content)
    if directive_err:
        raise UnsafeSourceError(directive_err)
    for extra in request.files:
        extra_name = Path(sanitize_filename(extra.filename, default="extra.c")).name
        directive_err = _find_disallowed_directive(extra_name, extra.content)
        if directive_err:
            raise UnsafeSourceError(directive_err)

    if not _VERIFY_SEMAPHORE.acquire(blocking=False):
        raise CompilerBusyError(
            "Compiler verification queue is busy. Please wait a moment and retry."
        )

    try:
        extra_names = [
            Path(sanitize_filename(f.filename, default="file.c")).name for f in request.files
        ]
        use_arduino_cli = _looks_like_arduino_sketch(safe_primary, request.content, extra_names)

        if use_arduino_cli:
            cli = find_arduino_cli()
            cores = list_installed_cores(cli)
            if not cli or target.core_id not in cores:
                reason = (
                    f"arduino-cli with core '{target.core_id}' is required to verify "
                    f"{target.board_type} sketches, "
                    "but was not found on this host."
                )
                return VerifyCompileResponse(
                    available=False,
                    supported=False,
                    success=False,
                    board_type=board_key,
                    fqbn=target.fqbn,
                    compiler_output=reason,
                    unavailable_reason=reason,
                )
            return _run_arduino_cli_compile(cli, target, safe_primary, request)

        is_cpp = ext in {".cpp", ".cc", ".cxx", ".hpp"}
        gcc_path = find_board_gcc(target, is_cpp=is_cpp)
        if not gcc_path:
            reason = (
                f"Installed cross-compiler for board '{target.board_type}' was not found on this "
                "host."
            )
            return VerifyCompileResponse(
                available=False,
                supported=False,
                success=False,
                board_type=board_key,
                fqbn=target.fqbn,
                compiler_output=reason,
                unavailable_reason=reason,
            )

        return _run_gcc_syntax_check(gcc_path, target, safe_primary, request)
    finally:
        _VERIFY_SEMAPHORE.release()


def _run_arduino_cli_compile(
    cli: str,
    target: BoardTarget,
    safe_primary: str,
    request: VerifyCompileRequest,
) -> VerifyCompileResponse:
    started = time.perf_counter()
    sketch_name = "embediq_verify_sketch"
    file_aliases: dict[str, str] = {}

    with tempfile.TemporaryDirectory(prefix="embediq_arduino_", ignore_cleanup_errors=True) as tmp:
        sketch_dir = Path(tmp) / sketch_name
        build_dir = Path(tmp) / "build"
        sketch_dir.mkdir(parents=True, exist_ok=True)
        build_dir.mkdir(parents=True, exist_ok=True)

        wrote_ino = False
        all_files: list[tuple[str, str]] = [(safe_primary, request.content)]
        for extra in request.files:
            extra_name = Path(sanitize_filename(extra.filename, default="extra.c")).name
            if extra_name != safe_primary:
                all_files.append((extra_name, extra.content))

        for fname, content in all_files:
            fext = Path(fname).suffix.lower()
            if fext not in SUPPORTED_VERIFY_EXTENSIONS:
                continue
            if fext == ".ino" and not wrote_ino:
                target_name = f"{sketch_name}.ino"
                file_aliases[target_name] = fname
                (sketch_dir / target_name).write_text(content, encoding="utf-8")
                wrote_ino = True
            else:
                file_aliases[fname] = fname
                (sketch_dir / fname).write_text(content, encoding="utf-8")

        if not wrote_ino:
            # arduino-cli expects <sketch_dir>/<sketch_name>.ino when compiling C/C++ Arduino files
            (sketch_dir / f"{sketch_name}.ino").write_text("", encoding="utf-8")

        try:
            proc = _run_isolated_subprocess(
                [
                    cli,
                    "compile",
                    "--fqbn",
                    target.fqbn,
                    "--build-path",
                    str(build_dir),
                    "--format",
                    "json",
                    "--no-color",
                    str(sketch_dir),
                ],
                timeout=90,
            )
        except subprocess.TimeoutExpired:
            elapsed = int((time.perf_counter() - started) * 1000)
            msg = "Compilation timed out after 90 seconds."
            return VerifyCompileResponse(
                available=True,
                supported=True,
                success=False,
                board_type=target.board_type,
                fqbn=target.fqbn,
                toolchain="arduino-cli",
                compiler_output=msg,
                diagnostics=[
                    CompilerDiagnosticItem(file=safe_primary, severity="error", message=msg)
                ],
                duration_ms=elapsed,
            )

    elapsed = int((time.perf_counter() - started) * 1000)
    stdout = proc.stdout or ""
    stderr = proc.stderr or ""
    diagnostics: list[CompilerDiagnosticItem] = []
    compiler_out = ""
    compiler_err = ""
    success = proc.returncode == 0
    program_bytes: int | None = None
    ram_bytes: int | None = None
    top_error = ""

    try:
        parsed = json.loads(stdout) if stdout.strip() else {}
    except json.JSONDecodeError:
        parsed = {}

    if isinstance(parsed, dict) and parsed:
        success = bool(parsed.get("success", success))
        compiler_out = str(parsed.get("compiler_out") or "")
        compiler_err = str(parsed.get("compiler_err") or "")
        top_error = str(parsed.get("error") or "")
        builder_res = parsed.get("builder_result") or {}
        if isinstance(builder_res, dict):
            raw_diags = builder_res.get("diagnostics") or []
            if isinstance(raw_diags, list):
                for item in raw_diags:
                    if not isinstance(item, dict):
                        continue
                    msg = str(item.get("message") or "").strip()
                    if not msg:
                        continue
                    diagnostics.append(
                        CompilerDiagnosticItem(
                            file=_clean_diag_filename(
                                str(item.get("file") or ""), file_aliases, safe_primary
                            ),
                            line=item.get("line") if isinstance(item.get("line"), int) else None,
                            column=item.get("column")
                            if isinstance(item.get("column"), int)
                            else None,
                            severity=_normalize_severity(str(item.get("severity") or "error")),  # type: ignore[arg-type]
                            message=msg,
                        )
                    )
            sections = builder_res.get("executable_sections_size") or []
            if isinstance(sections, list):
                for sec in sections:
                    if not isinstance(sec, dict):
                        continue
                    sec_name = str(sec.get("name") or "").lower()
                    size_val = sec.get("size")
                    if not isinstance(size_val, int):
                        continue
                    if sec_name in ("text", "flash"):
                        program_bytes = size_val
                    elif sec_name in ("data", "ram"):
                        ram_bytes = size_val

    combined_output_parts = [
        part.strip()
        for part in (compiler_err, compiler_out, stderr, top_error)
        if part and part.strip()
    ]
    if not combined_output_parts and not parsed:
        combined_output_parts = [part.strip() for part in (stdout, stderr) if part.strip()]
    combined_output = "\n".join(combined_output_parts)
    if not combined_output and success:
        combined_output = f"Verify succeeded for {target.fqbn} in {elapsed} ms."

    if not diagnostics and combined_output:
        diagnostics = _parse_text_diagnostics(combined_output, file_aliases, safe_primary)

    return VerifyCompileResponse(
        available=True,
        supported=True,
        success=success,
        board_type=target.board_type,
        fqbn=target.fqbn,
        toolchain="arduino-cli",
        compiler_output=_truncate_output(combined_output),
        diagnostics=diagnostics,
        duration_ms=elapsed,
        program_bytes=program_bytes,
        ram_bytes=ram_bytes,
    )


def _run_gcc_syntax_check(
    gcc_path: str,
    target: BoardTarget,
    safe_primary: str,
    request: VerifyCompileRequest,
) -> VerifyCompileResponse:
    started = time.perf_counter()
    file_aliases: dict[str, str] = {safe_primary: safe_primary}

    with tempfile.TemporaryDirectory(prefix="embediq_gcc_", ignore_cleanup_errors=True) as tmp:
        work_dir = Path(tmp)
        primary_path = work_dir / safe_primary
        primary_path.write_text(request.content, encoding="utf-8")

        for extra in request.files:
            extra_name = Path(sanitize_filename(extra.filename, default="header.h")).name
            if (
                extra_name != safe_primary
                and Path(extra_name).suffix.lower() in SUPPORTED_VERIFY_EXTENSIONS
            ):
                file_aliases[extra_name] = extra_name
                (work_dir / extra_name).write_text(extra.content, encoding="utf-8")

        try:
            proc = _run_isolated_subprocess(
                [
                    gcc_path,
                    "-fsyntax-only",
                    "-Wall",
                    "-Wextra",
                    "-fdiagnostics-color=never",
                    "-I",
                    str(work_dir),
                    str(primary_path),
                ],
                timeout=30,
            )
        except subprocess.TimeoutExpired:
            elapsed = int((time.perf_counter() - started) * 1000)
            msg = "Syntax check timed out after 30 seconds."
            return VerifyCompileResponse(
                available=True,
                supported=True,
                success=False,
                board_type=target.board_type,
                fqbn=target.fqbn,
                toolchain=Path(gcc_path).name,
                compiler_output=msg,
                diagnostics=[
                    CompilerDiagnosticItem(file=safe_primary, severity="error", message=msg)
                ],
                duration_ms=elapsed,
            )

    elapsed = int((time.perf_counter() - started) * 1000)
    raw_output = "\n".join(part for part in (proc.stderr.strip(), proc.stdout.strip()) if part)
    # Strip temporary directory prefix for clean, non-leaky diagnostics output
    cleaned_output = raw_output.replace(str(work_dir) + os.sep, "").replace(str(work_dir) + "/", "")
    diagnostics = _parse_text_diagnostics(raw_output, file_aliases, safe_primary)
    success = proc.returncode == 0
    if not cleaned_output and success:
        cleaned_output = (
            f"Syntax & type verification passed ({Path(gcc_path).name}, -Wall -Wextra) in "
            f"{elapsed} ms."
        )

    return VerifyCompileResponse(
        available=True,
        supported=True,
        success=success,
        board_type=target.board_type,
        fqbn=target.fqbn,
        toolchain=Path(gcc_path).name,
        compiler_output=_truncate_output(cleaned_output),
        diagnostics=diagnostics,
        duration_ms=elapsed,
    )
