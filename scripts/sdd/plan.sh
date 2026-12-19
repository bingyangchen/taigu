#!/usr/bin/env bash
# Runs the mechanical steps of a plan's life on its branch, by the rules in
# .agents/skills/sdd/references/plan.md and references/implement.md. "main" is origin/main after a
# fetch, and the approval commit is the one the branch's PR body links to.
#
# Usage, from the repository root on the plan's branch:
#   scripts/sdd/plan.sh approve <NNNN>   Sets the plan to approved in a commit of its own, pushes,
#                                        and links the commit in the PR body. Refuses when the
#                                        working tree has changes, the plan is not a draft, or
#                                        「還沒定案的問題」 is not empty.
#   scripts/sdd/plan.sh started <NNNN>   Prints the commit that started the implementation, or
#                                        nothing when it has not started.
#   scripts/sdd/plan.sh ready <NNNN>     Checks that the implementation can start.
#   scripts/sdd/plan.sh deviation <NNNN> Prints how the plan and the specs differ from the approved
#                                        ones, and which scope the doc review takes. Reads HEAD,
#                                        so commit first.
#   scripts/sdd/plan.sh archive <NNNN>   Sets the plan to done and moves it into docs/plans/archive/.
# Exits with 1 when a check fails or a step is refused, saying why, and with 2 when the arguments
# are wrong.

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

readonly PLAN_STAGE_PATHS=(docs/plans docs/specs design tests/manual)

usage="Usage: $0 approve | started | ready | deviation | archive <NNNN>"
command="${1:-}"
plan_id="${2:-}"
if ! [[ "$plan_id" =~ ^[0-9]{4}$ ]]; then
    echo "$usage" >&2
    exit 2
fi

load_env_vars
check_env dev

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

fail() {
    printf "${RED} ✗ %s${RESET}\n" "$1" >&2
    exit 1
}

# Runs scripts/sdd/plan.py with the working tree at /workspace and the scratch files at /work.
run_plan_py() {
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -T \
        -v "$(pwd):/workspace" -v "$work:/work" -e PYTHONDONTWRITEBYTECODE=1 \
        api-server python /workspace/scripts/sdd/plan.py "$@"
}

# Prints the plan's path, in docs/plans/ or, once archived, in docs/plans/archive/.
find_plan() {
    local -a paths=()
    local path
    for path in docs/plans/"$plan_id"-*.md docs/plans/archive/"$plan_id"-*.md; do
        if [ -f "$path" ]; then
            paths+=("$path")
        fi
    done
    if [ "${#paths[@]}" -ne 1 ]; then
        fail "Expected one plan $plan_id in docs/plans/ or docs/plans/archive/, found ${#paths[@]}."
    fi
    echo "${paths[0]}"
}

# Prints a field of the plan, such as `status`, from what `plan.py describe` printed.
describe_plan() {
    if [ ! -f "$work/description" ]; then
        run_plan_py describe "/workspace/$1" > "$work/description"
    fi
    sed -n "s/^$2=//p" "$work/description"
}

fetch_pull_request_body() {
    gh pr view --json body --jq .body > "$work/body.md"
}

find_approval_commit() {
    fetch_pull_request_body
    run_plan_py approval-commit /work/body.md "$plan_id" ||
        fail "The PR body links no approval commit of plan $plan_id."
}

# Prints the commit that started the implementation, as references/plan.md defines it.
find_implementation_start() {
    local approval_commit="$1"
    local commit
    local path
    local index=0
    mkdir -p "$work/changes"
    : > "$work/changes/changes.tsv"
    # Merge commits are left out: merging main does not start the implementation.
    for commit in $(git rev-list --reverse --no-merges "$approval_commit..HEAD" --not origin/main); do
        while IFS= read -r path; do
            index=$((index + 1))
            printf '%s\t%s\t%s\n' "$index" "$commit" "$path" >> "$work/changes/changes.tsv"
            git show "$commit^:$path" > "$work/changes/$index.old" 2>/dev/null ||
                rm -f "$work/changes/$index.old"
            git show "$commit:$path" > "$work/changes/$index.new" 2>/dev/null ||
                rm -f "$work/changes/$index.new"
        done < <(git diff-tree --no-commit-id -r --name-only "$commit" -- . \
            $(printf ":(exclude)%s " "${PLAN_STAGE_PATHS[@]}"))
    done
    run_plan_py find-start /work/changes
}

approve() {
    local plan
    local approval_commit
    local repository
    plan="$(find_plan)"
    if [ -n "$(git status --porcelain)" ]; then
        fail "Commit the branch's other changes first, so that the approval commit changes only the plan's status."
    fi
    if [ "$(describe_plan "$plan" status)" != draft ]; then
        fail "$plan is not a draft."
    fi
    if [ "$(describe_plan "$plan" open_questions)" = yes ]; then
        fail "「還沒定案的問題」 in $plan is not empty."
    fi
    run_plan_py set-status "/workspace/$plan" approved
    git add "$plan"
    git commit --quiet -m "Approve plan $plan_id"
    git push --quiet
    approval_commit="$(git rev-parse HEAD)"
    repository="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
    fetch_pull_request_body
    run_plan_py add-approval-link /work/body.md \
        "核准的 plan：[plan $plan_id](https://github.com/$repository/blob/$approval_commit/$plan)"
    gh pr edit --body-file "$work/body.md" > /dev/null
    echo "Approved plan $plan_id in $approval_commit."
}

started() {
    git fetch --quiet origin main
    find_implementation_start "$(find_approval_commit)"
}

ready() {
    local plan
    local approval_commit
    local dependency
    local archived
    local -a problems=()
    git fetch --quiet origin main
    if [ "$(gh pr view --json state --jq .state 2>/dev/null)" != OPEN ]; then
        fail "The branch has no open PR."
    fi
    plan="$(find_plan)"
    if [ "$(describe_plan "$plan" status)" != approved ]; then
        problems+=("$plan is not approved.")
    fi
    approval_commit="$(find_approval_commit)"
    if ! git cat-file -e "$approval_commit^{commit}" 2>/dev/null ||
        ! git merge-base --is-ancestor "$approval_commit" HEAD; then
        problems+=("The approval commit $approval_commit is not on the branch.")
    elif [ "$(git log -1 --format=%s "$approval_commit")" != "Approve plan $plan_id" ]; then
        problems+=("The approval commit $approval_commit is not the commit that approves plan $plan_id.")
    elif [ -z "$(find_implementation_start "$approval_commit")" ]; then
        # Once the implementation starts, references/implement.md step 3 governs plan changes.
        if [ -n "$(git log --no-merges --format=%h "$approval_commit..HEAD" --not origin/main \
            -- docs/plans docs/specs)" ]; then
            problems+=("Commits after the approval commit change docs/plans/ or docs/specs/: modify the plan as references/plan.md「修改 Plan」says.")
        fi
        for commit in $(git rev-list --merges "$approval_commit..HEAD" --not origin/main); do
            if [ -n "$(git diff-tree --cc --name-only "$commit" -- docs/plans docs/specs | tail -n +2)" ]; then
                problems+=("Merge $commit resolves a conflict in docs/plans/ or docs/specs/, which changes the plan: modify it as references/plan.md「修改 Plan」says.")
            fi
        done
    fi
    for dependency in $(describe_plan "$plan" depends_on); do
        archived="$(git ls-tree --name-only origin/main docs/plans/archive/ |
            grep "^docs/plans/archive/$dependency-" || true)"
        if [ -z "$archived" ] ||
            ! git show "origin/main:$archived" | grep -qx 'status: done'; then
            problems+=("Plan $dependency, which this plan depends on, is not done on main.")
        fi
    done
    if [ "${#problems[@]}" -gt 0 ]; then
        printf "${RED} ✗ %s${RESET}\n" "${problems[@]}" >&2
        exit 1
    fi
    echo "Plan $plan_id is ready to implement."
}

deviation() {
    local plan
    local approval_commit
    local approved_plan
    local main_in_branch
    local approval_base
    local expected_tree
    local main_touched_specs
    local spec_deviation
    git fetch --quiet origin main
    plan="$(find_plan)"
    approval_commit="$(find_approval_commit)"
    approved_plan="$(git diff-tree --no-commit-id -r --name-only "$approval_commit" -- docs/plans)"
    main_in_branch="$(git merge-base origin/main HEAD)"
    approval_base="$(git merge-base "$approval_commit" "$main_in_branch")"

    # The branch's spec files that the main merged in since the approval also changes.
    main_touched_specs="$(comm -12 \
        <(git diff --name-only "$approval_base" "$main_in_branch" -- docs/specs | sort) \
        <(git diff --name-only "$main_in_branch" HEAD -- docs/specs | sort))"

    echo "## The plan, against the approved one"
    diff -u --label "approved $approved_plan" --label "now $plan" \
        <(git show "$approval_commit:$approved_plan" | grep -v '^status: ') \
        <(git show "HEAD:$plan" | grep -v '^status: ') || true

    echo
    echo "## The specs, against the approved ones with the main merged in since"
    # What the branch would hold without deviations: the approval commit merged with that main.
    if expected_tree="$(git merge-tree --write-tree "$approval_commit" "$main_in_branch" 2>/dev/null)"; then
        spec_deviation="$(git diff "$expected_tree" HEAD -- docs/specs)"
        echo "$spec_deviation"
    else
        spec_deviation="unknown"
        echo "Main conflicts with the approved specs, so compare the two by reading them:"
        echo "### The specs the branch approved"
        git diff "$approval_base" "$approval_commit" -- docs/specs
        echo "### The specs the branch holds now"
        git diff "$main_in_branch" HEAD -- docs/specs
    fi

    echo
    echo "## The doc review"
    if [ -n "$main_touched_specs" ]; then
        echo "Review every change the branch makes under docs/specs/: main changed these spec files that the branch also changes:"
        echo "$main_touched_specs"
    elif [ -n "$spec_deviation" ]; then
        echo "Review the deviations in the specs above."
    else
        echo "No deviation in the specs, so no doc review for deviations."
    fi
}

archive() {
    local plan
    plan="$(find_plan)"
    if [[ "$plan" == docs/plans/archive/* ]]; then
        fail "$plan is already archived."
    fi
    run_plan_py set-status "/workspace/$plan" done
    git mv "$plan" docs/plans/archive/
    echo "Archived $plan as done."
}

case "$command" in
    approve | started | ready | deviation | archive) "$command" ;;
    *)
        echo "$usage" >&2
        exit 2
        ;;
esac
