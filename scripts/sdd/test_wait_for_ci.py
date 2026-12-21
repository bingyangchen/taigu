import json
import os
import subprocess
import sys
from pathlib import Path

_SCRIPT = Path(__file__).parent / "wait-for-ci.sh"
_HEAD_COMMIT = "0123456789abcdef0123456789abcdef01234567"
_PREVIOUS_COMMIT = "fedcba9876543210fedcba9876543210fedcba98"

# Stands in for `gh`. It checks that `run list` gets the full head commit and that `run watch` gets
# no `--exit-status`, and prints what the real `gh` prints after applying each call's `--jq`
# filter: the next answer of the call's kind from the scenario file, repeating the last one when
# the list runs out. Like the real `gh`, `run view` gives an empty conclusion until `run watch`
# has waited for that run.
_FAKE_GH = f"""\
import json
import sys

HEAD_COMMIT = {_HEAD_COMMIT!r}

arguments = sys.argv[1:]
scenario_path = sys.argv[0] + ".json"
with open(scenario_path) as scenario_file:
    scenario = json.load(scenario_file)
if arguments[:2] == ["pr", "view"] and "isDraft,headRefOid" in arguments:
    kind = "pr_state"
elif arguments[:2] == ["pr", "view"]:
    kind = "mergeable"
elif arguments[:2] == ["run", "list"]:
    if arguments[arguments.index("--commit") + 1] != HEAD_COMMIT:
        sys.exit("run list did not get the full head commit")
    kind = "run_list"
elif arguments[:2] == ["run", "watch"]:
    if "--exit-status" in arguments:
        sys.exit("run watch got --exit-status")
    scenario.setdefault("watched", []).append(arguments[2])
    with open(scenario_path, "w") as scenario_file:
        json.dump(scenario, scenario_file)
    sys.exit(0)
elif arguments[:2] == ["run", "view"]:
    if arguments[2] not in scenario.get("watched", []):
        print("")
        sys.exit(0)
    kind = "conclusion_of_" + arguments[2]
else:
    sys.exit("unexpected gh call: " + " ".join(arguments))
answers = scenario[kind]
if answers[0] is None:
    sys.exit("gh failed")
print(answers[0])
if len(answers) > 1:
    answers.pop(0)
with open(scenario_path, "w") as scenario_file:
    json.dump(scenario, scenario_file)
"""


def _run_script(
    tmp_path: Path, **scenario: list[str | None]
) -> subprocess.CompletedProcess:
    scenario.setdefault("pr_state", [f"false {_HEAD_COMMIT}"])
    scenario.setdefault("mergeable", ["MERGEABLE"])
    fake_gh = tmp_path / "gh"
    fake_gh.write_text(f"#!{sys.executable}\n{_FAKE_GH}")
    fake_gh.chmod(0o755)
    # Stands in for `git rev-parse HEAD` on the pushed branch.
    fake_git = tmp_path / "git"
    fake_git.write_text(f"#!/bin/sh\necho {_HEAD_COMMIT}\n")
    fake_git.chmod(0o755)
    (tmp_path / "gh.json").write_text(json.dumps(scenario))
    # bash comes from PATH on purpose, and every argument is fixed.
    return subprocess.run(  # noqa: S603
        ["bash", str(_SCRIPT), "368"],  # noqa: S607
        env={
            **os.environ,
            "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
            "WAIT_FOR_CI_POLL_INTERVAL_SECONDS": "0",
        },
        capture_output=True,
        check=False,
        text=True,
    )


def test_passes_once_the_run_started_by_marking_ready_succeeds(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        mergeable=["UNKNOWN", "MERGEABLE"],
        run_list=["111 skipped", "222 \n111 skipped"],
        conclusion_of_222=["success"],
    )

    assert result.returncode == 0, result.stderr
    assert "222" in result.stdout


def test_ignores_a_draft_run_that_was_still_in_progress(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        run_list=["111 ", "111 skipped", "222 success\n111 skipped"],
        conclusion_of_111=["skipped"],
        conclusion_of_222=["success"],
    )

    assert result.returncode == 0, result.stderr
    assert "222" in result.stdout


def test_waits_until_the_pr_head_is_the_pushed_commit(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        pr_state=[f"false {_PREVIOUS_COMMIT}", f"false {_HEAD_COMMIT}"],
        run_list=["222 success"],
        conclusion_of_222=["success"],
    )

    assert result.returncode == 0, result.stderr


def test_stops_when_the_pr_head_never_becomes_the_local_head(tmp_path: Path) -> None:
    result = _run_script(tmp_path, pr_state=[f"false {_PREVIOUS_COMMIT}"])

    assert result.returncode == 3
    assert "Push the branch" in result.stderr


def test_fails_when_the_run_fails(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path, run_list=["222 failure\n111 skipped"], conclusion_of_222=["failure"]
    )

    assert result.returncode == 1
    assert "failure" in result.stderr


def test_stops_when_the_pr_conflicts_with_its_base(tmp_path: Path) -> None:
    result = _run_script(tmp_path, mergeable=["UNKNOWN", "CONFLICTING"])

    assert result.returncode == 2


def test_stops_when_github_never_computes_mergeable(tmp_path: Path) -> None:
    result = _run_script(tmp_path, mergeable=["UNKNOWN"])

    assert result.returncode == 3


def test_stops_when_the_pr_is_a_draft(tmp_path: Path) -> None:
    result = _run_script(tmp_path, pr_state=[f"true {_HEAD_COMMIT}"])

    assert result.returncode == 3


def test_stops_when_only_draft_runs_exist(tmp_path: Path) -> None:
    result = _run_script(tmp_path, run_list=["111 skipped"])

    assert result.returncode == 3


def test_stops_when_gh_fails_while_reading_mergeable(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        mergeable=[None],
        run_list=["222 success"],
        conclusion_of_222=["success"],
    )

    assert result.returncode not in (0, 2, 3)
    assert "gh failed" in result.stderr


def test_stops_when_gh_fails_while_listing_runs(tmp_path: Path) -> None:
    result = _run_script(tmp_path, run_list=[None])

    assert result.returncode not in (0, 2, 3)
    assert "gh failed" in result.stderr
