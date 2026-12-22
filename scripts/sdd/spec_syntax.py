"""
Reads the spec syntax that .agents/skills/sdd/references/spec-conventions.md defines,
for the scripts in scripts/sdd/, so that they all read a spec the same way.
"""

import re

PREFIX_LINE = re.compile(r"^prefix:\s*([A-Z]+)\s*$")
REQUIREMENT_HEADING = re.compile(r"^### ([A-Z]+-R\d+)(?: |$)")
SCENARIO_LINE = re.compile(r"^- (\S+) (.+)$")
# Groups the scenario's requirement ID and its number.
SCENARIO_ID = re.compile(r"^([A-Z]+-R\d+)\.([1-9]\d*)$")

_FENCE = re.compile(r"^\s*(`{3,}|~{3,})")


def parse_lines_outside_code(text: str) -> tuple[list[tuple[int, str]], int | None]:
    """
    Returns each line outside fenced code blocks, with its 1-based line number, and the
    line number of a code block that never closes, if there is one.
    """
    lines: list[tuple[int, str]] = []
    opening_fence: str | None = None
    opening_line_number = 0
    for index, line in enumerate(text.split("\n")):
        fence = _FENCE.match(line)
        if opening_fence is None:
            if fence is None:
                lines.append((index + 1, line))
            else:
                opening_fence = fence.group(1)
                opening_line_number = index + 1
        elif _is_closing_fence(line.strip(), opening_fence):
            opening_fence = None
    return lines, opening_line_number if opening_fence is not None else None


def _is_closing_fence(stripped_line: str, opening_fence: str) -> bool:
    return len(stripped_line) >= len(opening_fence) and stripped_line == (
        opening_fence[0] * len(stripped_line)
    )
