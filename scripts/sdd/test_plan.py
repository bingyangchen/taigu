import pytest
from plan import (
    FileChange,
    add_approval_link,
    find_implementation_start,
    is_id_change_only,
    parse_approval_commit,
    parse_plan,
    set_plan_status,
)

_PLAN = """---
id: "0030"
title: demo
status: draft
specs:
  - docs/specs/capabilities/demo.md
depends_on:
  - "0028"
  - "0029"
---

# 0030 Demo

## 目標

目標。

## 還沒定案的問題

"""
_COMMIT = "0123456789abcdef0123456789abcdef01234567"
_LINK = f"核准的 plan：[plan 0030](https://github.com/owner/repo/blob/{_COMMIT}/docs/plans/0030-demo.md)"


def test_parse_plan_reads_status_dependencies_and_open_questions() -> None:
    summary = parse_plan(_PLAN)

    assert summary.status == "draft"
    assert summary.depends_on == ["0028", "0029"]
    assert not summary.has_open_questions


def test_parse_plan_reads_inline_dependencies_and_finds_open_questions() -> None:
    text = _PLAN.replace('depends_on:\n  - "0028"\n  - "0029"', 'depends_on: ["0027"]')

    summary = parse_plan(text + "- 要不要做？\n")

    assert summary.depends_on == ["0027"]
    assert summary.has_open_questions


def test_set_plan_status_changes_only_the_frontmatter() -> None:
    text = _PLAN + "status: draft 在內文裡\n"

    changed = set_plan_status(text, "approved")

    assert "status: approved\n" in changed
    assert changed.endswith("status: draft 在內文裡\n")


def test_set_plan_status_rejects_a_plan_without_status() -> None:
    with pytest.raises(ValueError, match="has no status"):
        set_plan_status("# 沒有 frontmatter\n", "approved")


def test_add_approval_link_follows_a_goal_of_several_paragraphs() -> None:
    body = "目標的第一段。\n\n目標的第二段。\n\n## 需要你注意的地方\n\n- 一件事\n"

    changed = add_approval_link(body, _LINK)

    assert changed == (
        f"目標的第一段。\n\n目標的第二段。\n\n{_LINK}\n\n## 需要你注意的地方\n\n- 一件事\n"
    )


def test_add_approval_link_replaces_an_earlier_link_where_it_is() -> None:
    old_link = _LINK.replace(_COMMIT, "f" * 40)
    body = (
        f"目標。\n\n{old_link}\n\n目標之後被移到這裡的段落。\n\n## 需要你注意的地方\n"
    )

    changed = add_approval_link(body, _LINK)

    assert (
        changed
        == f"目標。\n\n{_LINK}\n\n目標之後被移到這裡的段落。\n\n## 需要你注意的地方\n"
    )
    assert parse_approval_commit(changed, "0030") == _COMMIT


def test_add_approval_link_ends_a_body_without_headings() -> None:
    assert add_approval_link("目標。\n", _LINK) == f"目標。\n\n{_LINK}\n"


def test_parse_approval_commit_needs_the_plan_id() -> None:
    assert parse_approval_commit(f"目標。\n\n{_LINK}\n", "0031") is None


@pytest.mark.parametrize(
    ("old", "new"),
    [
        (
            '@pytest.mark.scenario("DEMO-R1.1", "DEMO-R1.2")\ndef test_a():\n    pass\n',
            '@pytest.mark.scenario("DEMO-R2.1")\ndef test_a():\n    pass\n',
        ),
        (
            '@pytest.mark.scenario("DEMO-R1.1")\ndef test_a():\n    pass\n',
            "def test_a():\n    pass\n",
        ),
        (
            'test("[DEMO-R1.1, DEMO-R1.2] adds a record", () => {});\n',
            'test("adds a record", () => {});\n',
        ),
        (
            "# Deletes the cookie (ACCT-R12) whatever the response is.\n",
            "# Deletes the cookie (ACCT-R10) whatever the response is.\n",
        ),
    ],
)
def test_renaming_or_deleting_ids_is_an_id_change_only(old: str, new: str) -> None:
    assert is_id_change_only(old, new)


@pytest.mark.parametrize(
    ("old", "new"),
    [
        (
            '@pytest.mark.scenario("DEMO-R1.1")\ndef test_a():\n    assert 1\n',
            '@pytest.mark.scenario("DEMO-R2.1")\ndef test_a():\n    assert 2\n',
        ),
        (
            "def test_a():\n    pass\n",
            '@pytest.mark.scenario("DEMO-R1.1")\ndef test_a():\n    pass\n',
        ),
        (
            'test("adds a record", () => {});\n',
            'test("[DEMO-R1.1] adds a record", () => {});\n',
        ),
    ],
)
def test_changing_code_or_adding_ids_is_more_than_an_id_change(
    old: str, new: str
) -> None:
    assert not is_id_change_only(old, new)


def test_implementation_starts_at_the_first_change_outside_the_plan_stage() -> None:
    changes = [
        FileChange("a", "docs/specs/capabilities/demo.md", "x", "y"),
        FileChange(
            "b",
            "api-server/main/demo/tests/unit/test_views.py",
            '@pytest.mark.scenario("DEMO-R1.1")\n',
            '@pytest.mark.scenario("DEMO-R1.2")\n',
        ),
        FileChange(
            "c",
            "frontend/src/demo.test.tsx",
            None,
            'test("[DEMO-R1.1] x", () => {});\n',
        ),
        FileChange("d", "api-server/main/demo/views.py", "x", "y"),
    ]
    changes.insert(
        2,
        FileChange(
            "b",
            "api-server/main/demo/views.py",
            "# DEMO-R1 says why.\n",
            "# DEMO-R2 says why.\n",
        ),
    )

    assert find_implementation_start(changes) == "c"
    assert find_implementation_start(changes[:2]) is None
