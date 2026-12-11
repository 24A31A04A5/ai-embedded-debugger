"""Mock AI responses for development and testing (Phase 12 feature flag).

WARNING: Only enable via ENABLE_MOCK_AI_RESPONSES=true in development.
Never use in production - returns simulated responses that do not represent
actual AI analysis.
"""

from __future__ import annotations

from app.schemas.context import AssembledDebugContext
from app.schemas.debug import DebugResponse, LikelyCause


def get_mock_diagnosis(context: AssembledDebugContext) -> DebugResponse:
    """Return a deterministic mock diagnosis for development/testing.

    This simulates a structured AI response without calling the actual LLM.
    """
    has_code = bool(context.firmware_code)
    has_compiler = bool(context.compiler_output)
    has_serial = bool(context.serial_logs)

    # Determine mock issue based on inputs
    if has_compiler and "undefined reference" in context.compiler_output.lower():
        title = "Missing function definition / linker error"
        description = (
            "The compiler output indicates an 'undefined reference' error, typically "
            "caused by a missing function implementation or incorrect linking."
        )
        fix = (
            "Ensure all declared functions have definitions. Check that all source files are "
            "included in the build. Verify library linking order."
        )
    elif has_compiler and (
        "expected" in context.compiler_output.lower() or "syntax" in context.compiler_output.lower()
    ):
        title = "C/C++ syntax error"
        description = (
            "The compiler reports a syntax error in the code. Common causes: missing "
            "semicolons, mismatched braces, incorrect type declarations."
        )
        fix = (
            "Review the indicated line and surrounding context. Check for missing semicolons, "
            "unclosed braces, or incorrect variable declarations."
        )
    elif has_serial and (
        "hard fault" in context.serial_logs.lower() or "exception" in context.serial_logs.lower()
    ):
        title = "Hard fault / exception detected in serial logs"
        description = (
            "The serial output shows a hard fault or exception. This typically "
            "indicates memory access violation, division by zero, or stack overflow."
        )
        fix = (
            "Enable fault handlers to get register dump. Check for null pointer dereferences, "
            "array bounds violations, and stack usage."
        )
    elif has_code and (
        "delay" in context.firmware_code.lower() or "sleep" in context.firmware_code.lower()
    ):
        title = "Potential timing/blocking issue"
        description = (
            "The code uses blocking delays which can cause missed interrupts, watchdog "
            "resets, or communication timeouts."
        )
        fix = (
            "Replace blocking delays with non-blocking timers or RTOS tasks. Use hardware "
            "timers for precise timing requirements."
        )
    else:
        title = "General debugging analysis"
        description = (
            "Based on the provided context, no specific common pattern was detected. "
            "The issue may require deeper analysis of the specific code and logs."
        )
        fix = (
            "Add more detailed compiler output or serial logs. Verify hardware connections. "
            "Check power supply stability."
        )

    return DebugResponse(
        problem_observed=(
            f"Mock analysis: {title}. "
            f"Inputs - Code: {has_code}, Compiler: {has_compiler}, Serial: {has_serial}. "
            f"{description}"
        ),
        evidence_used=[
            "Firmware code provided" if has_code else "No firmware code provided",
            "Compiler output provided" if has_compiler else "No compiler output",
            "Serial logs provided" if has_serial else "No serial logs",
        ],
        likely_causes=[
            LikelyCause(
                cause=title,
                plausibility="high",
            )
        ],
        recommended_steps=[
            "Verify the mock diagnosis matches your actual issue - This is a simulated response "
            "for development. Enable real AI analysis by setting ENABLE_MOCK_AI_RESPONSES=false",
            "Provide complete compiler error output and serial logs for better diagnosis",
        ],
        proposed_fix=fix,
        confidence_level="low",
        risks_limitations=(
            "This is a MOCK response for development only. "
            "Does not represent actual AI analysis. "
            "Never use mock responses for production debugging."
        ),
        follow_up_required=(
            "Complete compiler error output. "
            "Full serial log with timestamps. "
            "Hardware schematic if applicable."
        ),
    )
