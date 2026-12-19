#!/usr/bin/env bash
# Runs the mechanical steps of a plan's life on its branch, by the rules in
# .agents/skills/sdd/references/plan.md and references/implement.md. "main" is origin/main after a
# fetch, and the approval commit is the one the branch's PR body links to.
#
# Usage, from the repository root on the plan's branch:
#   scripts/sdd/plan.sh approve <NNNN>   Sets the plan to approved in a commit of its own, pushes,
#                                        and links the commit in the PR body. Refuses when the
#                                        working tree has changes, the plan is not a draft, or
#                                        「還沒定案的問題」 is not empty. Run it again to finish a
#                                        run that stopped after its commit.
#   scripts/sdd/plan.sh started <NNNN>   Prints the commit that started the implementation, or
#                                        nothing when it has not started or the plan was never
#                                        approved.
#   scripts/sdd/plan.sh ready <NNNN>     Checks that the implementation can start.
#   scripts/sdd/plan.sh deviation <NNNN> Prints how the plan and the specs differ from the approved
#                                        ones, and which scope the doc review takes. Reads HEAD,
#                                        so commit first.
#   scripts/sdd/plan.sh archive <NNNN>   Sets the plan to done and moves it into docs/plans/archive/.
# Exits with 1 when a check fails or a step is refused, saying why, and with 2 when the arguments
# are wrong.

set -euo pipefail
source ./scripts/common.sh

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
    print_in_color "$RED" " ✗ $1" >&2
    exit 1
}

# Runs scripts/sdd/plan.py with the working tree at /workspace and the scratch files at /work.
run_plan_py() {
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -T \
        -v "$PWD:/workspace" -v "$work:/work" -e PYTHONDONTWRITEBYTECODE=1 \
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

check_pull_request_is_open() {
    local state
    state="$(gh pr view --json state --jq .state)"
    if [ "$state" != OPEN ]; then
        fail "The branch's PR is not open."
    fi
}

fetch_pull_request_body() {
    gh pr view --json body --jq .body > "$work/body.md"
}

# Prints the approval commit that the PR body links to, or nothing when it links to none.
find_approval_commit() {
    fetch_pull_request_body
    run_plan_py approval-commit /work/body.md "$plan_id"
}

# Prints the approval commit that the PR body links to, and fails when it links to none.
get_approval_commit() {
    local approval_commit
    approval_commit="$(set -e; find_approval_commit)"
    if [ -z "$approval_commit" ]; then
        fail "The PR body links no approval commit of plan $plan_id."
    fi
    echo "$approval_commit"
}

# Prints the tree that merging the two commits gives, with conflict markers in the files that
# conflict, and then the paths of those files, one per line.
merge_trees() {
    # Exits with 1 when the merge conflicts, which is an answer here, not an error.
    git merge-tree --write-tree --name-only --no-messages "$1" "$2" || [ $? -eq 1 ]
}

# Fails unless the commit exists and is on the branch.
check_approval_commit_is_on_branch() {
    if ! git cat-file -e "$1^{commit}" 2>/dev/null || ! git merge-base --is-ancestor "$1" HEAD; then
        fail "The approval commit $1 is not on the branch."
    fi
}

# Prints the commit that started the implementation, as references/plan.md defines it.
find_implementation_start() {
    local approval_commit="$1"
    local commits
    local commit
    local path
    local index=0
    mkdir -p "$work/changes"
    : > "$work/changes/changes.tsv"
    # Merge commits are left out: merging main does not start the implementation.
    commits="$(git rev-list --reverse --no-merges "$approval_commit..HEAD" --not origin/main)"
    for commit in $commits; do
        git diff-tree --no-commit-id -r --name-only "$commit" > "$work/paths"
        while IFS= read -r path; do
            index=$((index + 1))
            printf '%s\t%s\t%s\n' "$index" "$commit" "$path" >> "$work/changes/changes.tsv"
            git show "$commit^:$path" > "$work/changes/$index.old" 2>/dev/null ||
                rm -f "$work/changes/$index.old"
            git show "$commit:$path" > "$work/changes/$index.new" 2>/dev/null ||
                rm -f "$work/changes/$index.new"
        done < "$work/paths"
    done
    run_plan_py find-start /work/changes
}

approve() {
    local plan
    local changes
    local description
    local status
    local has_open_questions
    local last_subject
    local approval_commit
    local repository
    plan="$(set -e; find_plan)"
    # Everything that can stop the steps below is checked first, so that a failure leaves no
    # approval commit without its link.
    check_pull_request_is_open
    changes="$(git status --porcelain)"
    if [ -n "$changes" ]; then
        fail "Commit the branch's other changes first, so that the approval commit changes only the plan's status."
    fi
    git fetch --quiet origin
    if ! git rev-parse --verify --quiet '@{upstream}' > /dev/null; then
        fail "The branch tracks no remote branch: push it with \`git push -u origin HEAD\` first."
    fi
    if ! git merge-base --is-ancestor '@{upstream}' HEAD; then
        fail "The remote branch has commits that this one lacks: merge them in first, so that the push goes through."
    fi
    description="$(set -e; run_plan_py describe "/workspace/$plan")"
    status="$(sed -n 's/^status=//p' <<< "$description")"
    last_subject="$(git log -1 --format=%s)"
    if [ "$status" = approved ] && [ "$last_subject" = "Approve plan $plan_id" ]; then
        echo "Finishing the approval that an earlier run committed."
    else
        if [ "$status" != draft ]; then
            fail "$plan is not a draft."
        fi
        has_open_questions="$(sed -n 's/^open_questions=//p' <<< "$description")"
        if [ "$has_open_questions" = yes ]; then
            fail "「還沒定案的問題」 in $plan is not empty."
        fi
        run_plan_py set-status "/workspace/$plan" approved
        git add "$plan"
        git commit --quiet -m "Approve plan $plan_id"
    fi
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
    local plan
    local approval_commit
    local description
    local status
    git fetch --quiet origin main
    plan="$(set -e; find_plan)"
    approval_commit="$(set -e; find_approval_commit)"
    if [ -z "$approval_commit" ]; then
        description="$(set -e; run_plan_py describe "/workspace/$plan")"
        status="$(sed -n 's/^status=//p' <<< "$description")"
        if [ "$status" = draft ]; then
            # The implementation starts after an approval, and this plan has none yet.
            return
        fi
        fail "The PR body links no approval commit of plan $plan_id."
    fi
    check_approval_commit_is_on_branch "$approval_commit"
    find_implementation_start "$approval_commit"
}

ready() {
    local plan
    local description
    local status
    local approval_commit
    local approval_subject
    local implementation_start
    local plan_commits
    local merges
    local commit
    local merge_output
    local merged_tree
    local dependencies
    local dependency
    local archived_plans
    local archived
    local path
    local dependency_status
    local -a problems=()
    git fetch --quiet origin main
    check_pull_request_is_open
    plan="$(set -e; find_plan)"
    description="$(set -e; run_plan_py describe "/workspace/$plan")"
    status="$(sed -n 's/^status=//p' <<< "$description")"
    if [ "$status" != approved ]; then
        problems+=("$plan is not approved.")
    fi
    approval_commit="$(set -e; get_approval_commit)"
    check_approval_commit_is_on_branch "$approval_commit"
    approval_subject="$(git log -1 --format=%s "$approval_commit")"
    if [ "$approval_subject" != "Approve plan $plan_id" ]; then
        fail "The approval commit $approval_commit is not the commit that approves plan $plan_id."
    fi
    implementation_start="$(set -e; find_implementation_start "$approval_commit")"
    # Once the implementation starts, references/implement.md step 3 governs plan changes.
    if [ -z "$implementation_start" ]; then
        plan_commits="$(git log --no-merges --format=%h "$approval_commit..HEAD" --not origin/main \
            -- docs/plans docs/specs)"
        if [ -n "$plan_commits" ]; then
            problems+=("Commits after the approval commit change docs/plans/ or docs/specs/: modify the plan as references/plan.md「修改 Plan」says.")
        fi
        merges="$(git rev-list --merges "$approval_commit..HEAD" --not origin/main)"
        for commit in $merges; do
            # A merge changes the plan when its result differs from what git merges by itself:
            # a resolved conflict, or one side's changes dropped. `git diff-tree --cc` would miss
            # the second and also list files that merged cleanly. Only the specs and the plan
            # count, as references/implement.md step 1 says: other files in docs/plans/, such as
            # roadmap.md, often conflict with main without changing the plan.
            merge_output="$(set -e; merge_trees "$commit^1" "$commit^2")"
            merged_tree="${merge_output%%$'\n'*}"
            if ! git diff --quiet "$merged_tree" "$commit" -- docs/specs "$plan"; then
                problems+=("Merge $commit resolves $plan or docs/specs/ differently from git's own merge, which changes the plan: modify it as references/plan.md「修改 Plan」says.")
            fi
        done
    fi
    dependencies="$(sed -n 's/^depends_on=//p' <<< "$description")"
    archived_plans="$(git ls-tree --name-only origin/main docs/plans/archive/)"
    for dependency in $dependencies; do
        archived=""
        while IFS= read -r path; do
            if [[ "$path" == "docs/plans/archive/$dependency-"* ]]; then
                archived="$path"
            fi
        done <<< "$archived_plans"
        dependency_status=""
        if [ -n "$archived" ]; then
            git show "origin/main:$archived" > "$work/dependency.md"
            description="$(set -e; run_plan_py describe /work/dependency.md)"
            dependency_status="$(sed -n 's/^status=//p' <<< "$description")"
        fi
        if [ "$dependency_status" != "done" ]; then
            problems+=("Plan $dependency, which this plan depends on, is not done on main.")
        fi
    done
    if [ "${#problems[@]}" -gt 0 ]; then
        for problem in "${problems[@]}"; do
            print_in_color "$RED" " ✗ $problem" >&2
        done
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
    local merge_output
    local spec_deviation
    git fetch --quiet origin main
    plan="$(set -e; find_plan)"
    approval_commit="$(set -e; get_approval_commit)"
    approved_plan="$(git diff-tree --no-commit-id -r --name-only "$approval_commit" -- docs/plans)"
    main_in_branch="$(git merge-base origin/main HEAD)"
    approval_base="$(git merge-base "$approval_commit" "$main_in_branch")"

    # The branch's spec files that the main merged in since the approval also changes.
    git diff --name-only "$approval_base" "$main_in_branch" -- docs/specs | sort > "$work/main-specs"
    git diff --name-only "$main_in_branch" HEAD -- docs/specs | sort > "$work/branch-specs"
    main_touched_specs="$(comm -12 "$work/main-specs" "$work/branch-specs")"

    echo "## The plan, against the approved one"
    git show "$approval_commit:$approved_plan" | sed '/^status: /d' > "$work/approved-plan.md"
    git show "HEAD:$plan" | sed '/^status: /d' > "$work/plan.md"
    # Exits with 1 when the files differ, which is an answer here, not an error.
    diff -u --label "approved $approved_plan" --label "now $plan" \
        "$work/approved-plan.md" "$work/plan.md" || [ $? -eq 1 ]

    echo
    echo "## The specs, against the approved ones with the main merged in since"
    # What the branch would hold without deviations: the approval commit merged with that main.
    merge_output="$(set -e; merge_trees "$approval_commit" "$main_in_branch")"
    expected_tree="${merge_output%%$'\n'*}"
    # The lines after the tree ID are the paths that conflict.
    if [[ "$merge_output" != *$'\n'docs/specs/* ]]; then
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
    plan="$(set -e; find_plan)"
    if [[ "$plan" == docs/plans/archive/* ]]; then
        fail "$plan is already archived."
    fi
    run_plan_py set-status "/workspace/$plan" "done"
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
