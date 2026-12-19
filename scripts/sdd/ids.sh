#!/usr/bin/env bash
# Gives out and checks plan, requirement, and scenario IDs, and renames IDs, by the rules in
# "檔案與 ID" in .agents/skills/sdd/references/spec-conventions.md and step 2 of
# .agents/skills/sdd/references/plan.md. "main" is origin/main after a fetch, and the open pull
# requests are those of other branches.
#
# Usage, from the repository root:
#   scripts/sdd/ids.sh next-plan             Prints the next plan ID.
#   scripts/sdd/ids.sh next <PREFIX>         Prints the next requirement ID of a prefix.
#   scripts/sdd/ids.sh next <requirement ID> Prints the next scenario ID of a requirement.
#   scripts/sdd/ids.sh check-prefix <PREFIX> Exits with 1 when main or an open pull request
#                                            already declares the prefix.
#   scripts/sdd/ids.sh check [--fix]         Checks the IDs that the branch adds. Exits with 1 when
#                                            one breaks the rules, after printing how to renumber;
#                                            with --fix, renumbers the spec IDs instead, and exits
#                                            with 1 only for what it cannot renumber.
#   scripts/sdd/ids.sh rename OLD=NEW ...    Renames IDs in every file but the archived plans.
# Exits with 2 when the arguments are wrong.

set -euo pipefail
source ./scripts/common.sh

load_env_vars
check_env dev

if [ $# -eq 0 ]; then
    echo "Usage: $0 next-plan | next <PREFIX or requirement ID> | check-prefix <PREFIX> | check [--fix] | rename OLD=NEW ..." >&2
    exit 2
fi
command="$1"

collected="$(mktemp -d)"
trap 'rm -rf "$collected"' EXIT

git ls-files --cached --others --exclude-standard --deduplicate > "$collected/files.txt"

if [ "$command" != rename ]; then
    git fetch --quiet origin main
    mkdir -p "$collected/main" "$collected/base" "$collected/open-pull-request-diffs"
    git archive origin/main docs/specs | tar -x -C "$collected/main"
    # What every change merged into main added to the specs, so that a deleted ID stays taken.
    # The options pin the diff format that ids.py reads, whatever the user's git config says.
    git log --first-parent --diff-merges=first-parent --format= -p --no-renames --no-color \
        --no-ext-diff --src-prefix=a/ --dst-prefix=b/ origin/main -- docs/specs \
        > "$collected/main-history.diff"
    # The main that the branch last merged, which tells the IDs the branch adds.
    base="$(git merge-base origin/main HEAD)"
    git archive "$base" docs/specs | tar -x -C "$collected/base"
    git ls-tree -r --name-only origin/main docs/plans > "$collected/main-plans.txt"
    branch="$(git branch --show-current)"
    gh pr list --state all --limit 100000 --json number,title,headRefName,isCrossRepository \
        > "$collected/pull-requests.json"
    # Written to a file first: in a for loop's word list, a failing gh would go unnoticed and
    # leave out every open pull request.
    # A fork's pull request can have the same branch name.
    BRANCH="$branch" gh pr list --state open --limit 100000 \
        --json number,headRefName,isCrossRepository \
        --jq '.[] | select(.isCrossRepository or .headRefName != env.BRANCH) | .number' \
        > "$collected/open-pull-requests.txt"
    while IFS= read -r number; do
        # Not `gh pr diff`, which GitHub refuses for a diff over its size limit.
        git fetch --quiet origin "pull/$number/head"
        # diff-tree, unlike git diff, ignores the user's diff config, such as diff.noprefix.
        pull_request_base="$(git merge-base origin/main FETCH_HEAD)"
        git diff-tree -p "$pull_request_base" FETCH_HEAD -- docs/specs docs/plans \
            > "$collected/open-pull-request-diffs/$number.diff"
    done < "$collected/open-pull-requests.txt"
fi

docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -T \
    -v "$PWD:/workspace" -v "$collected:/collected:ro" -e PYTHONDONTWRITEBYTECODE=1 \
    api-server python /workspace/scripts/sdd/ids.py --root /workspace --collected /collected \
    --branch "${branch:-}" --files /collected/files.txt "$@"
