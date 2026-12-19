"""Gives out and checks plan, requirement, and scenario IDs, and renames IDs, by the rules in
"檔案與 ID" in .agents/skills/sdd/references/spec-conventions.md and step 2 of
.agents/skills/sdd/references/plan.md.

Run scripts/sdd/ids.sh, which collects from git and GitHub what this reads.
"""

import argparse
import json
import re
import sys
from collections.abc import Iterable
from dataclasses import dataclass, field
from pathlib import Path

from spec_syntax import (
    PREFIX_LINE,
    REQUIREMENT_HEADING,
    SCENARIO_ID,
    SCENARIO_LINE,
    parse_lines_outside_code,
)

_SPECS_DIRECTORY = Path("docs/specs/capabilities")
_ARCHIVED_PLANS_DIRECTORY = "docs/plans/archive/"

_PLAN_FILE = re.compile(r"(?:^|/)(\d{4})-[^/]*\.md$")
_PULL_REQUEST_PLAN_ID = re.compile(r"^\[(?:plan |impl )?(\d{4})\]")
_REQUIREMENT_ID = re.compile(r"^([A-Z]+)-R(\d+)$")
_PREFIX = re.compile(r"^[A-Z]+$")
# A requirement ID, or a scenario ID, that does not continue another word or number.
_ID_TOKEN = re.compile(r"(?<![A-Za-z0-9-])([A-Z]+-R\d+)(?:\.(\d+))?")


@dataclass
class IdUsage:
    """The prefixes and the requirement and scenario numbers that a set of specs uses."""

    prefixes: set[str] = field(default_factory=set)
    prefix_to_requirement_numbers: dict[str, set[int]] = field(default_factory=dict)
    requirement_to_scenario_numbers: dict[str, set[int]] = field(default_factory=dict)

    def add_requirement(self, prefix: str, number: int) -> None:
        self.prefix_to_requirement_numbers.setdefault(prefix, set()).add(number)
        self.requirement_to_scenario_numbers.setdefault(f"{prefix}-R{number}", set())

    def add_scenario(self, requirement: str, number: int) -> None:
        self.requirement_to_scenario_numbers.setdefault(requirement, set()).add(number)

    def get_requirement_numbers(self, prefix: str) -> set[int]:
        return self.prefix_to_requirement_numbers.get(prefix, set())

    def get_scenario_numbers(self, requirement: str) -> set[int]:
        return self.requirement_to_scenario_numbers.get(requirement, set())


@dataclass(frozen=True)
class Requirement:
    id: str
    scenario_numbers: list[int]


@dataclass(frozen=True)
class Spec:
    path: str
    prefix: str | None
    requirements: list[Requirement]


@dataclass(frozen=True)
class Report:
    """What breaks the rules: problems to solve by hand, and spec IDs to renumber."""

    problems: list[str]
    old_id_to_new_id: dict[str, str]


def parse_spec(path: str, text: str) -> Spec:
    prefix = None
    requirements: list[Requirement] = []
    lines, _ = parse_lines_outside_code(text)
    for _, line in lines:
        if prefix is None and (prefix_line := PREFIX_LINE.match(line)):
            prefix = prefix_line[1]
        elif heading := REQUIREMENT_HEADING.match(line):
            requirements.append(Requirement(heading[1], []))
        elif (scenario := _parse_scenario_line(line)) and requirements:
            if scenario[0] == requirements[-1].id:
                requirements[-1].scenario_numbers.append(scenario[1])
    return Spec(path, prefix, requirements)


def make_spec_usage(specs: Iterable[Spec]) -> IdUsage:
    usage = IdUsage()
    for spec in specs:
        if spec.prefix:
            usage.prefixes.add(spec.prefix)
        for requirement in spec.requirements:
            prefix, number = _parse_requirement_id(requirement.id)
            usage.add_requirement(prefix, number)
            for scenario_number in requirement.scenario_numbers:
                usage.add_scenario(requirement.id, scenario_number)
    return usage


def make_diff_usage(diff: str) -> IdUsage:
    """Collects the IDs on the lines that a diff adds to docs/specs/. Every spec there counts,
    since the capability specs once sat in docs/specs/ itself."""
    usage = IdUsage()
    in_spec = False
    for line in diff.splitlines():
        if line.startswith("+++ "):
            in_spec = line.startswith("+++ b/docs/specs/")
            continue
        if not in_spec or not line.startswith("+"):
            continue
        added = line[1:]
        if prefix_line := PREFIX_LINE.match(added):
            usage.prefixes.add(prefix_line[1])
        elif heading := REQUIREMENT_HEADING.match(added):
            usage.add_requirement(*_parse_requirement_id(heading[1]))
        elif scenario := _parse_scenario_line(added):
            usage.add_scenario(*scenario)
    return usage


def list_diff_plan_paths(diff: str) -> list[str]:
    """Lists the files under docs/plans/ that a diff adds or changes. Their names give a pull
    request's plan ID when its title does not."""
    return [
        line.removeprefix("+++ b/")
        for line in diff.splitlines()
        if line.startswith("+++ b/docs/plans/")
    ]


def merge_usages(usages: Iterable[IdUsage]) -> IdUsage:
    merged = IdUsage()
    for usage in usages:
        merged.prefixes |= usage.prefixes
        for prefix, numbers in usage.prefix_to_requirement_numbers.items():
            merged.prefix_to_requirement_numbers.setdefault(prefix, set()).update(
                numbers
            )
        for requirement, numbers in usage.requirement_to_scenario_numbers.items():
            merged.requirement_to_scenario_numbers.setdefault(
                requirement, set()
            ).update(numbers)
    return merged


# Closed pull requests count too: an abandoned plan leaves nothing on main, so a later plan that
# reused its ID would share the ID with the abandoned plan's PR.
def parse_plan_ids(
    plan_paths: Iterable[str], pull_request_titles: Iterable[str]
) -> set[int]:
    plan_ids = {
        int(match[1]) for path in plan_paths if (match := _PLAN_FILE.search(path))
    }
    plan_ids.update(
        int(match[1])
        for title in pull_request_titles
        if (match := _PULL_REQUEST_PLAN_ID.match(title))
    )
    return plan_ids


def make_next_plan_id(used_plan_ids: set[int]) -> str:
    return f"{max(used_plan_ids, default=0) + 1:04d}"


# Open pull requests count too, because a plan or change uses up its IDs on its own branch before
# they reach main.
def make_next_id(target: str, used: IdUsage) -> str:
    """Gives the lowest free requirement ID of a prefix, or scenario ID of a requirement."""
    if _PREFIX.match(target):
        if (
            target not in used.prefixes
            and target not in used.prefix_to_requirement_numbers
        ):
            raise ValueError(f"No spec declares the prefix {target}")
        return f"{target}-R{_list_lowest_free_numbers(1, taken=used.get_requirement_numbers(target))[0]}"
    if _REQUIREMENT_ID.match(target):
        if target not in used.requirement_to_scenario_numbers:
            raise ValueError(f"No spec has {target}")
        return f"{target}.{_list_lowest_free_numbers(1, taken=used.get_scenario_numbers(target))[0]}"
    raise ValueError(
        f"{target} is neither a prefix, such as TRADE, nor a requirement ID, such as TRADE-R9"
    )


def find_prefix_users(
    prefix: str, main: IdUsage, pull_request_to_usage: dict[int, IdUsage]
) -> list[str]:
    users = ["main"] if prefix in main.prefixes else []
    users.extend(
        f"PR #{number}"
        for number, usage in sorted(pull_request_to_usage.items())
        if prefix in usage.prefixes
    )
    return users


def check_branch_ids(
    *,
    branch_specs: list[Spec],
    base: IdUsage,
    main: IdUsage,
    others: IdUsage,
    branch_plan_ids: list[int],
    plan_ids_used_elsewhere: set[int],
) -> Report:
    """Checks the IDs that the branch adds, and says how to renumber the spec IDs that break the
    rules.

    The branch adds the IDs that its specs have and base, the main it last merged, does not: main
    may have taken the same IDs since. Main holds every ID its specs ever had, so that a deleted
    ID stays a gap. The rules leave open the order of the IDs that a branch adds, so these only
    have to take the lowest numbers that main and the other open pull requests leave free. The
    IDs under a new spec or a new requirement have to count from 1 in list order.
    """
    problems: list[str] = []
    old_id_to_new_id: dict[str, str] = {}

    # Merging a main that took an ID the branch also added leaves the ID twice, and renaming
    # would rename both.
    problems.extend(
        f"{spec_id} appears more than once in the specs; give the one this branch added the ID that `scripts/sdd/ids.sh next` prints, by hand"
        for spec_id in _find_duplicate_ids(branch_specs)
    )

    all_plan_ids = plan_ids_used_elsewhere | set(branch_plan_ids)
    for plan_id in branch_plan_ids:
        if plan_id in plan_ids_used_elsewhere:
            problems.append(
                f"Plan {plan_id:04d} is also used on main or by another pull request; the next free ID is {make_next_plan_id(all_plan_ids)}. Renumber the plan as step 2 of references/plan.md says"
            )
        elif plan_id > 1 and plan_id - 1 not in all_plan_ids:
            problems.append(
                f"No plan uses {plan_id - 1:04d}, so plan {plan_id:04d} leaves a gap; the next free ID is {make_next_plan_id(all_plan_ids - {plan_id})}. Renumber the plan as step 2 of references/plan.md says"
            )

    for spec in branch_specs:
        if spec.prefix is None:
            problems.append(f"{spec.path} declares no prefix")
            continue
        is_new_spec = spec.prefix not in base.prefixes
        if is_new_spec and spec.prefix in main.prefixes | others.prefixes:
            problems.append(
                f"{spec.path} declares {spec.prefix}, which main or another open pull request also declares"
            )

        added_requirements = [
            requirement
            for requirement in spec.requirements
            if requirement.id not in base.requirement_to_scenario_numbers
        ]
        added_numbers = [_parse_requirement_id(r.id)[1] for r in added_requirements]
        if is_new_spec:
            new_numbers = list(range(1, len(added_numbers) + 1))
        else:
            new_numbers = _renumber_to_lowest_free(
                added_numbers,
                taken=main.get_requirement_numbers(spec.prefix)
                | others.get_requirement_numbers(spec.prefix),
            )
        requirement_to_new_requirement = {
            requirement.id: f"{spec.prefix}-R{new_number}"
            for requirement, new_number in zip(
                added_requirements, new_numbers, strict=True
            )
        }

        for requirement in spec.requirements:
            new_requirement = requirement_to_new_requirement.get(
                requirement.id, requirement.id
            )
            if requirement.id in requirement_to_new_requirement:
                new_scenario_numbers = list(
                    range(1, len(requirement.scenario_numbers) + 1)
                )
                scenario_numbers = requirement.scenario_numbers
            else:
                base_numbers = base.get_scenario_numbers(requirement.id)
                scenario_numbers = [
                    n for n in requirement.scenario_numbers if n not in base_numbers
                ]
                new_scenario_numbers = _renumber_to_lowest_free(
                    scenario_numbers,
                    taken=main.get_scenario_numbers(requirement.id)
                    | others.get_scenario_numbers(requirement.id),
                )
            if new_requirement != requirement.id:
                old_id_to_new_id[requirement.id] = new_requirement
            for old_number, new_number in zip(
                scenario_numbers, new_scenario_numbers, strict=True
            ):
                old_id = f"{requirement.id}.{old_number}"
                new_id = f"{new_requirement}.{new_number}"
                if new_id != old_id:
                    old_id_to_new_id[old_id] = new_id

    return Report(problems, old_id_to_new_id)


def parse_mapping(pairs: Iterable[str]) -> dict[str, str]:
    old_id_to_new_id: dict[str, str] = {}
    for pair in pairs:
        old_id, separator, new_id = pair.partition("=")
        kinds = {_get_id_kind(old_id), _get_id_kind(new_id)}
        if not separator or None in kinds or len(kinds) != 1:
            raise ValueError(
                f"{pair} is not OLD=NEW with two requirement IDs or two scenario IDs"
            )
        if old_id in old_id_to_new_id:
            raise ValueError(f"{old_id} is renamed twice")
        old_id_to_new_id[old_id] = new_id
    return old_id_to_new_id


def rename_ids(text: str, old_id_to_new_id: dict[str, str]) -> str:
    """Renames every ID at once, so that swapping two IDs works. Renaming a requirement also
    renames its scenarios, unless a scenario has a new ID of its own."""

    def rename(match: re.Match[str]) -> str:
        requirement, scenario_number = match[1], match[2]
        if scenario_number is None:
            return old_id_to_new_id.get(requirement, requirement)
        scenario = f"{requirement}.{scenario_number}"
        if scenario in old_id_to_new_id:
            return old_id_to_new_id[scenario]
        return f"{old_id_to_new_id.get(requirement, requirement)}.{scenario_number}"

    return _ID_TOKEN.sub(rename, text)


def rename_ids_in_files(
    root: Path, paths: Iterable[str], old_id_to_new_id: dict[str, str]
) -> list[str]:
    """Renames the IDs in every file but the archived plans, which keep the IDs of their time."""
    changed_paths: list[str] = []
    for path in paths:
        if path.startswith(_ARCHIVED_PLANS_DIRECTORY):
            continue
        file = root / path
        if not file.is_file():
            continue
        try:
            text = file.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        renamed = rename_ids(text, old_id_to_new_id)
        if renamed != text:
            file.write_text(renamed, encoding="utf-8")
            changed_paths.append(path)
    return changed_paths


def _parse_requirement_id(requirement: str) -> tuple[str, int]:
    match = _REQUIREMENT_ID.match(requirement)
    if match is None:
        raise ValueError(f"{requirement} is not a requirement ID")
    return match[1], int(match[2])


def _parse_scenario_line(line: str) -> tuple[str, int] | None:
    """Gives the requirement ID and the number of the scenario on a scenario line."""
    scenario_line = SCENARIO_LINE.match(line)
    scenario_id = SCENARIO_ID.match(scenario_line[1]) if scenario_line else None
    return (scenario_id[1], int(scenario_id[2])) if scenario_id else None


def _find_duplicate_ids(specs: list[Spec]) -> list[str]:
    seen: set[str] = set()
    duplicates: list[str] = []
    for spec in specs:
        for requirement in spec.requirements:
            ids = [requirement.id] + [
                f"{requirement.id}.{number}" for number in requirement.scenario_numbers
            ]
            for spec_id in ids:
                if spec_id in seen and spec_id not in duplicates:
                    duplicates.append(spec_id)
                seen.add(spec_id)
    return duplicates


def _get_id_kind(text: str) -> str | None:
    if _REQUIREMENT_ID.match(text):
        return "requirement"
    if SCENARIO_ID.match(text):
        return "scenario"
    return None


def _list_lowest_free_numbers(count: int, *, taken: set[int]) -> list[int]:
    free_numbers: list[int] = []
    candidate = 0
    while len(free_numbers) < count:
        candidate += 1
        if candidate not in taken:
            free_numbers.append(candidate)
    return free_numbers


def _renumber_to_lowest_free(numbers: list[int], *, taken: set[int]) -> list[int]:
    """Gives each number its new number: the numbers must be the lowest ones that no one else
    takes. A number already among them stays; the others take the rest in order."""
    if not numbers:
        return []
    allowed = _list_lowest_free_numbers(len(numbers), taken=taken)
    kept = set(numbers) & set(allowed)
    free = iter(n for n in allowed if n not in kept)
    new_numbers: list[int] = []
    seen: set[int] = set()
    for number in numbers:
        if number in kept and number not in seen:
            new_numbers.append(number)
            seen.add(number)
        else:
            new_numbers.append(next(free))
    return new_numbers


def _read_specs(specs_root: Path, relative_to: Path) -> list[Spec]:
    return [
        parse_spec(str(path.relative_to(relative_to)), path.read_text(encoding="utf-8"))
        for path in sorted(specs_root.rglob("*.md"))
    ]


@dataclass(frozen=True)
class _Collected:
    """What scripts/sdd/ids.sh collected from main and from the repository's pull requests."""

    main_usage: IdUsage
    pull_request_to_usage: dict[int, IdUsage]
    main_plan_paths: list[str]
    # The docs/plans/ files that the open pull requests add or change.
    pull_request_plan_paths: list[str]
    pull_requests: list[dict]


def _read_collected(collected: Path) -> _Collected:
    main_usage = merge_usages(
        [
            _read_spec_usage(collected / "main"),
            make_diff_usage(
                (collected / "main-history.diff").read_text(encoding="utf-8")
            ),
        ]
    )
    diffs = {
        int(diff.stem): diff.read_text(encoding="utf-8")
        for diff in sorted((collected / "open-pull-request-diffs").glob("*.diff"))
    }
    pull_request_to_usage = {
        number: make_diff_usage(diff) for number, diff in diffs.items()
    }
    return _Collected(
        main_usage=main_usage,
        pull_request_to_usage=pull_request_to_usage,
        main_plan_paths=(collected / "main-plans.txt")
        .read_text(encoding="utf-8")
        .splitlines(),
        pull_request_plan_paths=[
            path for diff in diffs.values() for path in list_diff_plan_paths(diff)
        ],
        pull_requests=json.loads(
            (collected / "pull-requests.json").read_text(encoding="utf-8")
        ),
    )


def _read_spec_usage(tree: Path) -> IdUsage:
    return make_spec_usage(_read_specs(tree / _SPECS_DIRECTORY, tree))


def _rename_and_report(
    root: Path, files: Path, old_id_to_new_id: dict[str, str]
) -> None:
    paths = files.read_text(encoding="utf-8").splitlines()
    changed_paths = rename_ids_in_files(root, paths, old_id_to_new_id)
    for old_id, new_id in old_id_to_new_id.items():
        sys.stdout.write(f"Renumbered {old_id} to {new_id}\n")
    for path in changed_paths:
        sys.stdout.write(f"Changed {path}\n")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True, help="The working tree")
    parser.add_argument(
        "--collected", type=Path, help="What scripts/sdd/ids.sh collected"
    )
    parser.add_argument("--branch", default="", help="The current branch")
    parser.add_argument(
        "--files",
        type=Path,
        help="A file listing the files to rename IDs in, one path a line",
    )
    subcommands = parser.add_subparsers(dest="command", required=True)
    subcommands.add_parser("next-plan")
    next_parser = subcommands.add_parser("next")
    next_parser.add_argument("target")
    check_prefix_parser = subcommands.add_parser("check-prefix")
    check_prefix_parser.add_argument("prefix")
    check_parser = subcommands.add_parser("check")
    check_parser.add_argument("--fix", action="store_true")
    rename_parser = subcommands.add_parser("rename")
    rename_parser.add_argument("pairs", nargs="+")
    args = parser.parse_args()

    try:
        if args.command == "rename":
            old_id_to_new_id = parse_mapping(args.pairs)
            _rename_and_report(args.root, args.files, old_id_to_new_id)
            return 0

        collected = _read_collected(args.collected)
        main_usage = collected.main_usage
        others = merge_usages(collected.pull_request_to_usage.values())
        plan_paths = collected.main_plan_paths + collected.pull_request_plan_paths
        if args.command == "next-plan":
            titles = [pull_request["title"] for pull_request in collected.pull_requests]
            sys.stdout.write(
                f"{make_next_plan_id(parse_plan_ids(plan_paths, titles))}\n"
            )
            return 0

        branch_specs = _read_specs(args.root / _SPECS_DIRECTORY, args.root)
        if args.command == "next":
            used = merge_usages([main_usage, others, make_spec_usage(branch_specs)])
            sys.stdout.write(f"{make_next_id(args.target, used)}\n")
            return 0
        if args.command == "check-prefix":
            users = find_prefix_users(
                args.prefix, main_usage, collected.pull_request_to_usage
            )
            if users:
                sys.stdout.write(
                    f"{args.prefix} is already declared on {', '.join(users)}\n"
                )
                return 1
            return 0

        other_titles = [
            pull_request["title"]
            for pull_request in collected.pull_requests
            if pull_request["isCrossRepository"]
            or pull_request["headRefName"] != args.branch
        ]
        main_plan_paths = set(collected.main_plan_paths)
        # Archived ones count too: a plan's branch archives it before the PR is ready for review.
        branch_plan_ids = [
            int(match[1])
            for path in sorted((args.root / "docs/plans").rglob("*.md"))
            if str(path.relative_to(args.root)) not in main_plan_paths
            and (match := _PLAN_FILE.search(path.name))
        ]
        report = check_branch_ids(
            branch_specs=branch_specs,
            base=_read_spec_usage(args.collected / "base"),
            main=main_usage,
            others=others,
            branch_plan_ids=branch_plan_ids,
            plan_ids_used_elsewhere=parse_plan_ids(plan_paths, other_titles),
        )
    except ValueError as error:
        sys.stderr.write(f"{error}\n")
        return 2

    for problem in report.problems:
        sys.stdout.write(f"{problem}\n")
    if args.fix:
        _rename_and_report(args.root, args.files, report.old_id_to_new_id)
    else:
        for old_id, new_id in report.old_id_to_new_id.items():
            sys.stdout.write(f"Renumber {old_id} to {new_id}\n")
    return 1 if report.problems or (report.old_id_to_new_id and not args.fix) else 0


if __name__ == "__main__":
    sys.exit(main())
