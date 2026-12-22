from pathlib import Path

import pytest
from ids import (
    IdUsage,
    Report,
    check_branch_ids,
    list_diff_plan_paths,
    make_diff_usage,
    make_next_id,
    make_next_plan_id,
    make_spec_usage,
    merge_usages,
    parse_mapping,
    parse_plan_ids,
    parse_spec,
    rename_ids,
    rename_ids_in_files,
)


def _make_spec_text(prefix: str, requirement_to_scenarios: dict[int, list[int]]) -> str:
    lines = ["---", f"prefix: {prefix}", "---", "", "# Demo", "", "## 需求"]
    for requirement, scenarios in requirement_to_scenarios.items():
        lines += ["", f"### {prefix}-R{requirement} 規則", ""]
        for scenario in scenarios:
            lines += [f"- {prefix}-R{requirement}.{scenario} 情境", "  - 前提：x"]
    return "\n".join(lines)


def _make_usage(prefix: str, requirement_to_scenarios: dict[int, list[int]]) -> IdUsage:
    return make_spec_usage(
        [parse_spec("demo.md", _make_spec_text(prefix, requirement_to_scenarios))]
    )


def test_parse_spec_skips_code_blocks() -> None:
    text = (
        _make_spec_text("DEMO", {1: [1, 2]})
        + "\n\n```markdown\n### DEMO-R9 範例\n- DEMO-R9.1 範例\n```"
    )

    spec = parse_spec("demo.md", text)

    assert spec.prefix == "DEMO"
    assert [(r.id, r.scenario_numbers) for r in spec.requirements] == [
        ("DEMO-R1", [1, 2])
    ]


def test_diff_usage_reads_only_lines_added_to_specs() -> None:
    diff = "\n".join(
        [
            "+++ b/docs/specs/old.md",
            "+### OLD-R2 拆檔之前的規則",
            "+++ b/docs/specs/capabilities/demo.md",
            "+prefix: NEW",
            "+### DEMO-R4 新規則",
            "+- DEMO-R4.1 新情境",
            "-- DEMO-R3.9 刪掉的情境",
            "+++ b/tests/manual/demo.md",
            "+### DEMO-R8 不是 spec",
        ]
    )

    usage = make_diff_usage(diff)

    assert usage.prefixes == {"NEW"}
    assert usage.get_requirement_numbers("DEMO") == {4}
    assert usage.get_scenario_numbers("DEMO-R4") == {1}
    assert usage.get_scenario_numbers("DEMO-R3") == set()
    assert usage.get_requirement_numbers("OLD") == {2}


def test_next_plan_id_counts_closed_pull_requests_and_old_title_formats() -> None:
    plan_ids = parse_plan_ids(
        ["docs/plans/archive/0012-a.md", "docs/plans/roadmap.md"],
        ["[0013] A", "[plan 0015] B", "[impl 0014] C", "Fix something"],
    )

    assert make_next_plan_id(plan_ids) == "0016"


def test_next_plan_id_counts_a_plan_that_an_open_pull_request_adds() -> None:
    diff = "\n".join(
        [
            "diff --git a/docs/plans/0020-b.md b/docs/plans/0020-b.md",
            "new file mode 100644",
            "--- /dev/null",
            "+++ b/docs/plans/0020-b.md",
            "@@ -0,0 +1 @@",
            "+# B",
            "--- a/docs/specs/demo.md",
            "+++ b/docs/specs/demo.md",
        ]
    )

    plan_ids = parse_plan_ids(
        ["docs/plans/archive/0012-a.md", *list_diff_plan_paths(diff)],
        ["Change something"],
    )

    assert make_next_plan_id(plan_ids) == "0021"


def test_next_id_counts_main_open_pull_requests_and_the_branch() -> None:
    used = merge_usages(
        [
            _make_usage("DEMO", {1: [1, 2], 2: [1]}),
            make_diff_usage(
                "+++ b/docs/specs/capabilities/demo.md\n+- DEMO-R1.5 別的 PR"
            ),
            _make_usage("DEMO", {3: [1]}),
        ]
    )

    assert make_next_id("DEMO", used) == "DEMO-R4"
    assert make_next_id("DEMO-R1", used) == "DEMO-R1.3"
    assert make_next_id("DEMO-R3", used) == "DEMO-R3.2"


def test_next_id_skips_an_id_that_main_deleted() -> None:
    used = merge_usages(
        [
            _make_usage("DEMO", {1: [1, 2]}),
            make_diff_usage(
                "+++ b/docs/specs/capabilities/demo.md\n+- DEMO-R1.3 刪掉的情境"
            ),
        ]
    )

    assert make_next_id("DEMO-R1", used) == "DEMO-R1.4"


@pytest.mark.parametrize(
    ("target", "message"),
    [
        ("NOPE", "No spec declares the prefix NOPE"),
        ("DEMO-R9", "No spec has DEMO-R9"),
        ("demo", "demo is neither a prefix"),
    ],
)
def test_next_id_rejects_unknown_targets(target: str, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        make_next_id(target, _make_usage("DEMO", {1: [1]}))


def _check(
    branch: dict[int, list[int]],
    *,
    main: dict[int, list[int]],
    base: dict[int, list[int]] | None = None,
    others: str = "",
    prefix: str = "DEMO",
    main_prefix: str = "DEMO",
) -> Report:
    return check_branch_ids(
        branch_specs=[parse_spec("demo.md", _make_spec_text(prefix, branch))],
        base=_make_usage(main_prefix, main if base is None else base),
        main=_make_usage(main_prefix, main),
        others=make_diff_usage(others),
        branch_plan_ids=[],
        plan_ids_used_elsewhere=set(),
    )


def test_check_accepts_ids_after_the_largest_in_use_in_any_order() -> None:
    report = _check({1: [1, 3, 2], 2: [1]}, main={1: [1]})

    assert report.problems == []
    assert report.old_id_to_new_id == {}


def test_check_moves_branch_ids_off_numbers_another_pull_request_uses() -> None:
    others = "+++ b/docs/specs/capabilities/demo.md\n+### DEMO-R2 別的 PR\n+- DEMO-R1.2 別的 PR"

    report = _check({1: [1, 2], 2: [1, 2]}, main={1: [1]}, others=others)

    assert report.old_id_to_new_id == {
        "DEMO-R1.2": "DEMO-R1.3",
        "DEMO-R2": "DEMO-R3",
        "DEMO-R2.1": "DEMO-R3.1",
        "DEMO-R2.2": "DEMO-R3.2",
    }


def test_check_moves_branch_ids_off_numbers_main_took_since_the_branch_merged_it() -> (
    None
):
    report = _check({1: [1, 2], 2: [1]}, main={1: [1, 2], 2: []}, base={1: [1]})

    assert report.old_id_to_new_id == {
        "DEMO-R1.2": "DEMO-R1.3",
        "DEMO-R2": "DEMO-R3",
        "DEMO-R2.1": "DEMO-R3.1",
    }


def test_check_reports_an_id_that_merging_main_left_twice() -> None:
    text = _make_spec_text("DEMO", {1: [1, 2]}) + "\n- DEMO-R1.2 另一個情境"

    report = check_branch_ids(
        branch_specs=[parse_spec("demo.md", text)],
        base=_make_usage("DEMO", {1: [1, 2]}),
        main=_make_usage("DEMO", {1: [1, 2]}),
        others=IdUsage(),
        branch_plan_ids=[],
        plan_ids_used_elsewhere=set(),
    )

    assert len(report.problems) == 1
    assert "DEMO-R1.2" in report.problems[0]


def test_check_keeps_ids_that_no_one_else_uses_below_another_pull_requests() -> None:
    others = "+++ b/docs/specs/capabilities/demo.md\n+### DEMO-R3 別的 PR"

    report = _check({1: [1], 2: [1]}, main={1: [1]}, others=others)

    assert report.old_id_to_new_id == {}


def test_check_keeps_an_id_that_main_skipped_by_merging_a_higher_one_first() -> None:
    report = _check({1: [1], 2: [1]}, main={1: [1], 3: []}, base={1: [1]})

    assert report.old_id_to_new_id == {}


def test_check_closes_gaps_and_keeps_ids_that_are_already_right() -> None:
    report = _check({1: [1, 2, 5], 4: [1]}, main={1: [1]})

    assert report.old_id_to_new_id == {
        "DEMO-R1.5": "DEMO-R1.3",
        "DEMO-R4": "DEMO-R2",
        "DEMO-R4.1": "DEMO-R2.1",
    }


def test_check_counts_a_new_requirement_and_a_new_spec_from_1_in_list_order() -> None:
    report = _check({3: [2, 1], 1: [1]}, main={}, prefix="NEW", main_prefix="DEMO")

    assert report.old_id_to_new_id == {
        "NEW-R3": "NEW-R1",
        "NEW-R3.2": "NEW-R1.1",
        "NEW-R3.1": "NEW-R1.2",
        "NEW-R1": "NEW-R2",
        "NEW-R1.1": "NEW-R2.1",
    }


def test_check_reports_a_prefix_another_pull_request_declares() -> None:
    others = "+++ b/docs/specs/capabilities/other.md\n+prefix: NEW"

    report = _check({1: [1]}, main={}, prefix="NEW", others=others)

    assert len(report.problems) == 1


def test_check_reports_a_plan_id_used_elsewhere_with_the_next_free_one() -> None:
    report = check_branch_ids(
        branch_specs=[],
        base=IdUsage(),
        main=IdUsage(),
        others=IdUsage(),
        branch_plan_ids=[29],
        plan_ids_used_elsewhere={28, 29},
    )

    assert len(report.problems) == 1
    assert "0030" in report.problems[0]


def test_check_reports_a_plan_id_that_leaves_a_gap() -> None:
    report = check_branch_ids(
        branch_specs=[],
        base=IdUsage(),
        main=IdUsage(),
        others=IdUsage(),
        branch_plan_ids=[31],
        plan_ids_used_elsewhere={28, 29},
    )

    assert len(report.problems) == 1
    assert "0030" in report.problems[0]


def test_rename_swaps_ids_and_carries_scenarios_with_their_requirement() -> None:
    mapping = parse_mapping(
        ["DEMO-R1=DEMO-R2", "DEMO-R2=DEMO-R1", "DEMO-R1.3=DEMO-R2.9"]
    )

    renamed = rename_ids(
        "DEMO-R1, DEMO-R1.2, DEMO-R1.3, [DEMO-R2.1], DEMO-R12, XDEMO-R1, DEMO-R1.",
        mapping,
    )

    assert (
        renamed
        == "DEMO-R2, DEMO-R2.2, DEMO-R2.9, [DEMO-R1.1], DEMO-R12, XDEMO-R1, DEMO-R2."
    )


@pytest.mark.parametrize(
    "pair", ["DEMO-R1=DEMO-R2.1", "DEMO-R1", "demo-R1=DEMO-R2", "DEMO-R1.1=DEMO-R1.x"]
)
def test_parse_mapping_rejects_malformed_pairs(pair: str) -> None:
    with pytest.raises(ValueError, match="is not OLD=NEW"):
        parse_mapping([pair])


def test_rename_in_files_leaves_archived_plans(tmp_path: Path) -> None:
    for path in ["docs/specs/capabilities/demo.md", "docs/plans/archive/0001-a.md"]:
        (tmp_path / path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / path).write_text("DEMO-R1.1\n", encoding="utf-8")

    changed = rename_ids_in_files(
        tmp_path,
        [
            "docs/specs/capabilities/demo.md",
            "docs/plans/archive/0001-a.md",
            "missing.md",
        ],
        {"DEMO-R1.1": "DEMO-R1.2"},
    )

    assert changed == ["docs/specs/capabilities/demo.md"]
    assert (tmp_path / "docs/plans/archive/0001-a.md").read_text(
        encoding="utf-8"
    ) == "DEMO-R1.1\n"
