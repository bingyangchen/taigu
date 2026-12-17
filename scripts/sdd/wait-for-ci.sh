#!/usr/bin/env bash
# Waits for the `Lint and test` run that checks a ready-for-review PR's head commit, for the rule
# in "Rules That Apply Everywhere" in .agents/skills/sdd/SKILL.md.
#
# Usage: scripts/sdd/wait-for-ci.sh <PR number>, run on the branch's local checkout after pushing.
# Exits with:
#   0 when the run ends as `success`.
#   1 when the run ends with another conclusion.
#   2 when the PR conflicts with its base branch, so no run starts.
#   3 when the PR is a draft, or in time its head does not become the local HEAD, GitHub does not
#     compute whether it can merge, or no run starts.
# Any other failure of `gh` also ends the script with a nonzero code and `gh`'s own message.

set -euo pipefail

readonly WORKFLOW_FILE="lint-and-test.yaml"
readonly POLL_INTERVAL_SECONDS="${WAIT_FOR_CI_POLL_INTERVAL_SECONDS:-5}"
# GitHub computes `mergeable` and starts the run in the background, usually within seconds.
readonly MAX_POLLS=60

pr="${1:?Usage: $0 <PR number>}"

head_commit="$(git rev-parse HEAD)"

# GitHub moves the PR's head to a pushed commit in the background, so right after a push the PR
# may still show the previous commit and its runs.
polls=0
while true; do
    pr_state="$(gh pr view "$pr" --json isDraft,headRefOid --jq '"\(.isDraft) \(.headRefOid)"')"
    is_draft="${pr_state% *}"
    pr_head="${pr_state#* }"
    if [ "$is_draft" = true ]; then
        echo "PR #$pr is still a draft, so no job runs." >&2
        exit 3
    fi
    [ "$pr_head" = "$head_commit" ] && break
    polls=$((polls + 1))
    if [ "$polls" -ge "$MAX_POLLS" ]; then
        echo "PR #$pr's head is $pr_head, not the local HEAD $head_commit. Push the branch first." >&2
        exit 3
    fi
    sleep "$POLL_INTERVAL_SECONDS"
done

polls=0
while true; do
    mergeable="$(gh pr view "$pr" --json mergeable --jq .mergeable)"
    [ "$mergeable" != UNKNOWN ] && break
    polls=$((polls + 1))
    if [ "$polls" -ge "$MAX_POLLS" ]; then
        echo "GitHub has not computed whether PR #$pr can merge." >&2
        exit 3
    fi
    sleep "$POLL_INTERVAL_SECONDS"
done
if [ "$mergeable" = CONFLICTING ]; then
    echo "PR #$pr conflicts with its base branch, so no run starts." >&2
    exit 2
fi

# Opening the PR, or pushing to it, while it was a draft started runs of the same head commit
# that skip every job, as the workflow's header comment requires, and end as `skipped` (seen on
# PR #368). One of them may still be in progress, with no conclusion yet, when it is listed.
polls=0
while true; do
    # Newest first, one "<run ID> <conclusion>" per line.
    runs="$(gh run list --workflow "$WORKFLOW_FILE" --commit "$head_commit" \
        --json databaseId,conclusion --jq '.[] | "\(.databaseId) \(.conclusion)"')"
    run_id=""
    while read -r listed_run_id listed_conclusion; do
        if [ "$listed_conclusion" != skipped ]; then
            run_id="$listed_run_id"
            break
        fi
    done <<< "$runs"
    if [ -n "$run_id" ]; then
        gh run watch "$run_id" > /dev/null
        conclusion="$(gh run view "$run_id" --json conclusion --jq .conclusion)"
        case "$conclusion" in
            success)
                echo "Run $run_id of $head_commit passed."
                exit 0
                ;;
            skipped) ;;
            *)
                echo "Run $run_id of $head_commit ended as $conclusion: gh run view $run_id --log-failed" >&2
                exit 1
                ;;
        esac
    fi
    polls=$((polls + 1))
    if [ "$polls" -ge "$MAX_POLLS" ]; then
        echo "No $WORKFLOW_FILE run of $head_commit started." >&2
        exit 3
    fi
    sleep "$POLL_INTERVAL_SECONDS"
done
