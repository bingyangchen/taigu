import json
import os
import subprocess
import sys
from pathlib import Path

_SCRIPT = Path(__file__).parent / "wait-for-ci.sh"
_HEAD_COMMIT = "abc123"

# Stands in for `gh`. It prints what the real `gh` prints after applying the `--jq` filter of
# each call in wait-for-ci.sh, taking the next answer of the call's kind from the scenario file
# and repeating the last one when the list runs out.
_FAKE_GH = """\
import json
import sys

arguments = sys.argv[1:]
scenario_path = sys.argv[0] + ".json"
with open(scenario_path) as scenario_file:
    scenario = json.load(scenario_file)
if arguments[:2] == ["pr", "view"] and "isDraft,headRefOid" in arguments:
    kind = "pr_state"
elif arguments[:2] == ["pr", "view"]:
    kind = "mergeable"
elif arguments[:2] == ["run", "list"]:
    kind = "run_list"
elif arguments[:2] == ["run", "watch"]:
    sys.exit(0)
elif arguments[:2] == ["run", "view"]:
    kind = "conclusion_of_" + arguments[2]
else:
    sys.exit("unexpected gh call: " + " ".join(arguments))
answers = scenario[kind]
print(answers[0])
if len(answers) > 1:
    answers.pop(0)
with open(scenario_path, "w") as scenario_file:
    json.dump(scenario, scenario_file)
"""


def _run_script(tmp_path: Path, **scenario: list[str]) -> subprocess.CompletedProcess:
    scenario.setdefault("pr_state", [f"false {_HEAD_COMMIT}"])
    scenario.setdefault("mergeable", ["MERGEABLE"])
    fake_gh = tmp_path / "gh"
    fake_gh.write_text(f"#!{sys.executable}\n{_FAKE_GH}")
    fake_gh.chmod(0o755)
    (tmp_path / "gh.json").write_text(json.dumps(scenario))
    return subprocess.run(
        ["bash", str(_SCRIPT), "368"],
        env={
            **os.environ,
            "PATH": f"{tmp_path}{os.pathsep}{os.environ['PATH']}",
            "WAIT_FOR_CI_POLL_INTERVAL_SECONDS": "0",
        },
        capture_output=True,
        text=True,
    )


def test_passes_once_the_run_started_by_marking_ready_succeeds(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        mergeable=["UNKNOWN", "MERGEABLE"],
        run_list=["", "111"],
        conclusion_of_111=["success"],
    )

    assert result.returncode == 0, result.stderr


def test_ignores_a_draft_run_that_was_still_in_progress(tmp_path: Path) -> None:
    result = _run_script(
        tmp_path,
        run_list=["111", "222"],
        conclusion_of_111=["skipped"],
        conclusion_of_222=["success"],
    )

    assert result.returncode == 0, result.stderr


def test_fails_when_the_run_fails(tmp_path: Path) -> None:
    result = _run_script(tmp_path, run_list=["111"], conclusion_of_111=["failure"])

    assert result.returncode == 1
    assert "failure" in result.stderr


def test_stops_when_the_pr_conflicts_with_its_base(tmp_path: Path) -> None:
    result = _run_script(tmp_path, mergeable=["UNKNOWN", "CONFLICTING"])

    assert result.returncode == 2


def test_stops_when_the_pr_is_a_draft(tmp_path: Path) -> None:
    result = _run_script(tmp_path, pr_state=[f"true {_HEAD_COMMIT}"])

    assert result.returncode == 3


def test_stops_when_no_run_starts(tmp_path: Path) -> None:
    result = _run_script(tmp_path, run_list=[""])

    assert result.returncode == 3
