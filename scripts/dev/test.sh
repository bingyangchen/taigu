#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make

CHECKS=(codespell ruff prettier stylelint vitest pytest scenarios eslint actionlint zizmor shellcheck)
SHARED_INPUTS=(scripts/dev/test.sh scripts/common.sh compose.dev.yaml)

# Prints the paths that a check reads besides SHARED_INPUTS and its images. A path missing here
# lets the check be skipped after only that path changed. The keys hash only the files git does
# not ignore, because CI checks a new checkout, which has none of the ignored files.
print_check_inputs() {
    case "$1" in
        codespell) echo . ;;
        ruff) printf '%s\n' api-server scheduler scripts/sdd ;;
        pytest) printf '%s\n' api-server scheduler ;;
        prettier | stylelint | vitest | eslint) echo frontend ;;
        actionlint | zizmor) echo .github ;;
        shellcheck) printf '%s\n' "${SHELL_SCRIPT_PATHSPECS[@]}" .shellcheckrc ;;
        *)
            print_in_color "$RED" " ✗ print_check_inputs does not list the check '$1'." >&2
            exit 1
            ;;
    esac
}

# Prints the dev images that a check runs in. compose.dev.yaml pins the version of every other
# image.
print_check_images() {
    case "$1" in
        codespell | ruff) echo api-server ;;
        pytest) printf '%s\n' api-server scheduler ;;
        prettier | stylelint | vitest | eslint) echo frontend ;;
        actionlint | zizmor | shellcheck) ;;
        *)
            print_in_color "$RED" " ✗ print_check_images does not list the check '$1'." >&2
            exit 1
            ;;
    esac
}

abort_with_usage() {
    print_in_color "$RED" " ✗ $1" >&2
    printf "Usage: make test [ONLY=<checks>] [SKIP=<checks>] [FORCE=1]\n" >&2
    printf "<checks> is a comma-separated list of: %s\n" "${CHECKS[*]}" >&2
    exit 1
}

validate_check() {
    # shellcheck disable=SC2310 # is_one_of only compares strings, so nothing in it can fail.
    if ! is_one_of "$1" "${CHECKS[@]}"; then
        abort_with_usage "Unknown check: '$1'."
    fi
}

mode=""
force=false

# Padded with spaces so that " $check " matches only a whole name.
listed=" "

select_checks() {
    local name
    local -a names
    if [ -n "$mode" ]; then
        abort_with_usage "Give ONLY or SKIP, not both."
    fi
    mode="$1"

    # `read` drops one trailing empty field, so the appended comma makes an empty name
    # anywhere in the list, including at its end, reach validate_check.
    IFS=',' read -ra names <<< "$2,"
    for name in "${names[@]}"; do
        name="${name// /}"
        validate_check "$name"
        listed="$listed$name "
    done
}

# Validate the arguments before running anything, so a typo fails at once instead of
# after minutes of checks.
for argument in "$@"; do
    case "$argument" in
        --only=*) select_checks only "${argument#--only=}" ;;
        --skip=*) select_checks skip "${argument#--skip=}" ;;
        --force=1) force=true ;;
        --force=*) abort_with_usage "FORCE takes only 1, not '${argument#--force=}'." ;;
        *) abort_with_usage "Unknown argument: '$argument'." ;;
    esac
done

selected=""
skipped=""
for check in "${CHECKS[@]}"; do
    is_listed=false
    case "$listed" in
        *" $check "*) is_listed=true ;;
    esac
    case "$mode:$is_listed" in
        only:false | skip:true) skipped="$skipped $check" ;;
        *) selected="$selected $check" ;;
    esac
done
if [ -z "$selected" ]; then
    abort_with_usage "SKIP leaves no check to run."
fi

load_env_vars
check_env dev
ensure_dev_images_are_current

passed_keys_directory="$(git rev-parse --git-path taigu-test-passed-keys)"
mkdir -p "$passed_keys_directory"
for check in "${CHECKS[@]}"; do
    touch "$passed_keys_directory/$check"
done
pending_keys_directory="$(mktemp -d)"
trap 'rm -rf "$pending_keys_directory"' EXIT

# Prints a key of everything a check's result depends on.
make_check_key() {
    local check="$1"
    local listing
    local input
    local image
    local -a inputs=()
    listing="$(set -e; print_check_inputs "$check")"
    while IFS= read -r input; do
        inputs+=("$input")
    done <<< "$listing"
    listing="$(set -e; print_check_images "$check")"
    {
        echo "$check"
        make_files_hash "${SHARED_INPUTS[@]}"
        make_files_hash "${inputs[@]}"
        # Ignored by git, so make_files_hash leaves it out, but the containers read it.
        if [ -f .env ]; then
            git hash-object .env
        fi
        for image in $listing; do
            docker image inspect --format '{{.Id}}' "$DOCKER_USERNAME/$image:dev"
        done
    } > "$pending_keys_directory/$check.contents"
    git hash-object "$pending_keys_directory/$check.contents"
}

# Records that the check passed, under the key it had before it ran. If the key is different now,
# the check ran on other files or images than the key stands for, so nothing is recorded. That
# happens when a file is edited during the run, or when another worktree rebuilds a dev image,
# since every worktree uses the same image tags.
record_pass() {
    local check="$1"
    local key
    local key_before
    read -r key_before < "$pending_keys_directory/$check"
    key="$(set -e; make_check_key "$check")"
    if [ "$key" != "$key_before" ]; then
        print_in_color "$YELLOW" "Not recording that $check passed: something it depends on changed while it ran."
        return
    fi
    if ! grep -qxF "$key" "$passed_keys_directory/$check"; then
        echo "$key" >> "$passed_keys_directory/$check"
    fi
}

# The keys are made before any check runs, so that record_pass can tell whether one changed during
# the run. The scenario check always runs: it passes with warnings about scenarios that have
# neither a test nor a manual section, which a skipped run would hide.
unchanged=""
to_run=""
for check in $selected; do
    if [ "$check" = scenarios ]; then
        to_run="$to_run $check"
        continue
    fi
    key="$(set -e; make_check_key "$check")"
    if ! $force && grep -qxF "$key" "$passed_keys_directory/$check"; then
        unchanged="$unchanged $check"
    else
        to_run="$to_run $check"
        echo "$key" > "$pending_keys_directory/$check"
    fi
done

if [ -n "$unchanged" ]; then
    unchanged="${unchanged# }"
    print_in_color "$YELLOW" "Not running ${unchanged// /, }: nothing they depend on changed since they last passed. Run with FORCE=1 to run them anyway."
    echo
fi

run_check() {
    case "$1" in
        codespell)
            print_in_color "$BLUE" "Running codespell..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server codespell --config=.codespellrc
            printf "Passed!\n\n"
            ;;
        ruff)
            print_in_color "$BLUE" "Running Ruff..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server ruff check ./api-server/ ./scheduler/ ./scripts/sdd/ --config=./api-server/ruff.toml --no-cache
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server ruff format --check ./api-server/ ./scheduler/ ./scripts/sdd/ --config=./api-server/ruff.toml --no-cache
            printf "\n"
            ;;
        prettier)
            print_in_color "$BLUE" "Running Prettier..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run format:check
            printf "\n"
            ;;
        stylelint)
            print_in_color "$BLUE" "Running Stylelint..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              frontend npm run lint:style
            printf "Passed!\n\n"
            ;;
        vitest)
            print_in_color "$BLUE" "Running frontend tests..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              frontend npm test -- --run
            printf "\n"
            ;;
        pytest)
            print_in_color "$BLUE" "Running Pytest..."
            docker compose -f compose.dev.yaml --progress quiet run --rm api-server pytest
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              -v "$PWD/scheduler:/scheduler:ro" -w /scheduler scheduler pytest
            printf "\n"
            ;;
        scenarios)
            print_in_color "$BLUE" "Checking spec scenarios..."
            bash ./scripts/dev/check-scenarios.sh
            printf "\n"
            ;;
        eslint)
            print_in_color "$BLUE" "Running ESLint..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run lint
            ;;
        actionlint)
            print_in_color "$BLUE" "Running actionlint..."
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps actionlint
            printf "Passed!\n\n"
            ;;
        zizmor)
            print_in_color "$BLUE" "Running zizmor..."
            # Offline, so that no GitHub token of the developer's reaches the container. CI also
            # runs the audits that need the GitHub API.
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps zizmor --offline .
            printf "\n"
            ;;
        shellcheck)
            print_in_color "$BLUE" "Running ShellCheck..."
            bash ./scripts/dev/lint-shell.sh
            printf "Passed!\n\n"
            ;;
        *)
            print_in_color "$RED" " ✗ run_check has no way to run the check '$1'." >&2
            exit 1
            ;;
    esac
}

for check in $to_run; do
    run_check "$check"
    if [ "$check" != scenarios ]; then
        record_pass "$check"
    fi
done

if [ -z "$skipped" ] && [ -z "$unchanged" ]; then
    print_in_color "$GREEN" " ✔ All tests passed"
else
    notes=""
    if [ -n "$skipped" ]; then
        skipped="${skipped# }"
        notes="skipped: ${skipped// /, }"
    fi
    if [ -n "$unchanged" ]; then
        notes="${notes:+$notes; }unchanged since they last passed: ${unchanged// /, }"
    fi
    printf '%s ✔ All selected checks passed%s %s(%s)%s\n' "$GREEN" "$RESET" "$YELLOW" "$notes" "$RESET"
fi
