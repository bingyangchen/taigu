"""
Reads and edits plan files and PR bodies, and finds the commit that started a plan's
implementation, for scripts/sdd/plan.sh, which collects from git and GitHub what this
reads.

The rules are in plan.md, implement.md, and finish.md in
.agents/skills/sdd/references/.
"""

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

# A commit that changes only these, or only renames or deletes the requirement and
# scenario IDs that other files name, does not start the implementation: the plan stage
# writes them.
_PLAN_STAGE_DIRECTORIES = ("docs/plans/", "docs/specs/", "design/", "tests/manual/")
_SCENARIO_MARK_LINE = re.compile(r"^\s*@pytest\.mark\.scenario\(.*\)\s*$")
_SCENARIO_ID = r"[A-Z]+-R\d+\.\d+"
_TITLE_SCENARIO_IDS = re.compile(rf"\[{_SCENARIO_ID}(?:,\s*{_SCENARIO_ID})*\]\s*")
_ANY_ID = re.compile(r"[A-Z]+-R\d+(?:\.\d+)?")

_FRONTMATTER = re.compile(r"\A---\n(.*?)\n---\n", re.DOTALL)
_STATUS_LINE = re.compile(r"^status:.*$", re.MULTILINE)
_OPEN_QUESTIONS_HEADING = "## 還沒定案的問題"
_PLAN_ID = re.compile(r"\d{4}")
_APPROVAL_LINE_PREFIX = "核准的 plan："


@dataclass(frozen=True)
class FileChange:
    """
    A file that a commit changed, with its text before and after; None where it did not
    exist.
    """

    commit: str
    path: str
    old_text: str | None
    new_text: str | None


@dataclass(frozen=True)
class PlanSummary:
    status: str | None
    depends_on: list[str]
    has_open_questions: bool


def is_id_change_only(old_text: str, new_text: str) -> bool:
    """
    Tells whether a file differs only by renamed or deleted requirement and scenario
    IDs, as when the plan stage renumbers or deletes them. A file that names more IDs
    than before, such as a test that gets a scenario mark, is implementation work.
    """
    return len(_ANY_ID.findall(new_text)) <= len(
        _ANY_ID.findall(old_text)
    ) and _strip_ids(old_text) == _strip_ids(new_text)


def find_implementation_start(changes: list[FileChange]) -> str | None:
    """
    Gives the first commit, of changes in commit order, that changes a file the plan
    stage does not write.
    """
    for change in changes:
        if change.path.startswith(_PLAN_STAGE_DIRECTORIES):
            continue
        if (
            change.old_text is not None
            and change.new_text is not None
            and is_id_change_only(change.old_text, change.new_text)
        ):
            continue
        return change.commit
    return None


def parse_plan(text: str) -> PlanSummary:
    frontmatter_match = _FRONTMATTER.match(text)
    frontmatter = frontmatter_match.group(1) if frontmatter_match else ""
    status = None
    depends_on: list[str] = []
    key = None
    for line in frontmatter.splitlines():
        if not line.startswith((" ", "-")):
            key, _, value = line.partition(":")
            value = value.strip()
            if key == "status":
                status = value.strip("\"'")
            elif key == "depends_on":
                depends_on.extend(_PLAN_ID.findall(value))
        elif key == "depends_on":
            depends_on.extend(_PLAN_ID.findall(line))
    return PlanSummary(status, depends_on, _has_open_questions(text))


def set_plan_status(text: str, status: str) -> str:
    frontmatter_match = _FRONTMATTER.match(text)
    if frontmatter_match is None or not _STATUS_LINE.search(frontmatter_match.group(1)):
        raise ValueError("The plan has no status in its frontmatter")
    end = frontmatter_match.end()
    return _STATUS_LINE.sub(f"status: {status}", text[:end], count=1) + text[end:]


def parse_approval_commit(body: str, plan_id: str) -> str | None:
    match = re.search(
        rf"^{_APPROVAL_LINE_PREFIX}\[plan {plan_id}\]\(https://github\.com/[^/]+/[^/]+/blob/([0-9a-f]{{40}})/",
        body,
        re.MULTILINE,
    )
    return match.group(1) if match else None


def add_approval_link(body: str, link_line: str) -> str:
    """
    Replaces an earlier approval link where it is. When the body has none, puts the link
    after the plan's 目標, which is everything before the body's first heading.
    """
    lines = body.strip("\n").split("\n")
    for index, line in enumerate(lines):
        if line.startswith(_APPROVAL_LINE_PREFIX):
            lines[index] = link_line
            return "\n".join(lines) + "\n"
    heading_index = next(
        (index for index, line in enumerate(lines) if line.startswith("## ")),
        len(lines),
    )
    goal = "\n".join(lines[:heading_index]).strip("\n")
    rest = "\n".join(lines[heading_index:])
    return "\n\n".join(part for part in (goal, link_line, rest) if part) + "\n"


def _strip_ids(text: str) -> str:
    # Deleting every ID of a mark or a title deletes the mark line or the bracket too.
    lines = [line for line in text.splitlines() if not _SCENARIO_MARK_LINE.match(line)]
    stripped = _TITLE_SCENARIO_IDS.sub("", "\n".join(lines))
    return _ANY_ID.sub("", stripped)


def _has_open_questions(text: str) -> bool:
    lines = text.splitlines()
    if _OPEN_QUESTIONS_HEADING not in lines:
        return False
    section = lines[lines.index(_OPEN_QUESTIONS_HEADING) + 1 :]
    for line in section:
        if line.startswith("## "):
            break
        if line.strip():
            return True
    return False


def _read_changes(directory: Path) -> list[FileChange]:
    r"""
    Reads the changes that scripts/sdd/plan.sh writes: changes.tsv lists, in commit
    order, `<index>\t<commit>\t<path>`, and <index>.old and <index>.new hold the texts
    that existed.
    """
    changes = []
    for line in (directory / "changes.tsv").read_text(encoding="utf-8").splitlines():
        index, commit, path = line.split("\t")
        old_file, new_file = directory / f"{index}.old", directory / f"{index}.new"
        changes.append(
            FileChange(
                commit,
                path,
                old_file.read_text(encoding="utf-8", errors="replace")
                if old_file.exists()
                else None,
                new_file.read_text(encoding="utf-8", errors="replace")
                if new_file.exists()
                else None,
            )
        )
    return changes


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    subcommands = parser.add_subparsers(dest="command", required=True)
    describe_parser = subcommands.add_parser("describe")
    describe_parser.add_argument("plan", type=Path)
    set_status_parser = subcommands.add_parser("set-status")
    set_status_parser.add_argument("plan", type=Path)
    set_status_parser.add_argument("status")
    approval_commit_parser = subcommands.add_parser("approval-commit")
    approval_commit_parser.add_argument("body", type=Path)
    approval_commit_parser.add_argument("plan_id")
    add_link_parser = subcommands.add_parser("add-approval-link")
    add_link_parser.add_argument("body", type=Path)
    add_link_parser.add_argument("link_line")
    find_start_parser = subcommands.add_parser("find-start")
    find_start_parser.add_argument("changes", type=Path)
    args = parser.parse_args()

    try:
        if args.command == "describe":
            summary = parse_plan(args.plan.read_text(encoding="utf-8"))
            sys.stdout.write(
                f"status={summary.status or ''}\n"
                f"depends_on={' '.join(summary.depends_on)}\n"
                f"open_questions={'yes' if summary.has_open_questions else 'no'}\n"
            )
        elif args.command == "set-status":
            text = args.plan.read_text(encoding="utf-8")
            args.plan.write_text(set_plan_status(text, args.status), encoding="utf-8")
        elif args.command == "approval-commit":
            commit = parse_approval_commit(
                args.body.read_text(encoding="utf-8"), args.plan_id
            )
            if commit is not None:
                sys.stdout.write(f"{commit}\n")
        elif args.command == "add-approval-link":
            body = args.body.read_text(encoding="utf-8")
            args.body.write_text(
                add_approval_link(body, args.link_line), encoding="utf-8"
            )
        else:
            commit = find_implementation_start(_read_changes(args.changes))
            if commit is not None:
                sys.stdout.write(f"{commit}\n")
    except ValueError as error:
        sys.stderr.write(f"{error}\n")
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
