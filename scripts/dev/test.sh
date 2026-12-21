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
        # The scenario check reads specs, plans, tests/manual/, and the tests of every service.
        codespell | scenarios) echo . ;;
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
        scenarios) printf '%s\n' api-server frontend ;;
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
work_directory="$(mktemp -d)"
trap 'rm -rf "$work_directory"' EXIT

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
    } > "$work_directory/$check.contents"
    git hash-object "$work_directory/$check.contents"
}

# Records that the check passed, under the key it had before it ran. If the key is different now,
# the check ran on other files or images than the key stands for, so nothing is recorded. That
# happens when a file is edited during the run, or when another worktree rebuilds a dev image,
# since every worktree uses the same image tags.
record_pass() {
    local check="$1"
    local key
    local key_before
    read -r key_before < "$work_directory/$check.key"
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
# the run.
already_passed=""
to_run=""
for check in $selected; do
    key="$(set -e; make_check_key "$check")"
    if ! $force && grep -qxF "$key" "$passed_keys_directory/$check"; then
        already_passed="$already_passed $check"
    else
        to_run="$to_run $check"
        echo "$key" > "$work_directory/$check.key"
    fi
done

# Prints the line that names a check while the check runs.
print_check_label() {
    case "$1" in
        codespell) echo "Running codespell..." ;;
        ruff) echo "Running Ruff..." ;;
        prettier) echo "Running Prettier..." ;;
        stylelint) echo "Running Stylelint..." ;;
        vitest) echo "Running frontend tests..." ;;
        pytest) echo "Running Pytest..." ;;
        scenarios) echo "Checking spec scenarios..." ;;
        eslint) echo "Running ESLint..." ;;
        actionlint) echo "Running actionlint..." ;;
        zizmor) echo "Running zizmor..." ;;
        shellcheck) echo "Running ShellCheck..." ;;
        *)
            print_in_color "$RED" " ✗ print_check_label does not list the check '$1'." >&2
            exit 1
            ;;
    esac
}

# Prints the warnings in the output of a check that passed, or nothing when there are none. For a
# check that runs on Node, it also prints Node's warnings, such as one about a deprecated rule.
print_check_warnings() {
    local check="$1"
    local output="$2"
    case "$check" in
        # Each of these prints a warning on a line marked with its log level, such as an invalid
        # `# noqa` comment in Ruff or a file that codespell cannot decode.
        codespell) grep '^WARNING:' "$output" || true ;;
        ruff) grep '^warning:' "$output" || true ;;
        prettier)
            grep '^\[warn\]' "$output" || true
            print_node_warnings "$output"
            ;;
        zizmor) grep -F ' WARN ' "$output" || true ;;
        # A lint rule's warning already fails ESLint and Stylelint (`--max-warnings 0`, see
        # frontend/package.json), so only Node's warnings are left to print. Stylelint emits one
        # when its config uses a deprecated rule. ESLint prints nothing when eslint.config.js uses
        # a deprecated rule, so whoever upgrades ESLint or one of its plugins has to look for such
        # rules in the changelog.
        eslint | stylelint) print_node_warnings "$output" ;;
        # The scenario check also runs the scripts in scripts/sdd/ and their tests.
        scenarios)
            print_pytest_warnings "$output"
            grep -F ': warning: ' "$output" || true
            print_node_warnings "$output"
            ;;
        pytest) print_pytest_warnings "$output" ;;
        # Reading the warnings out of Vitest's output is a workaround. Once the roadmap's
        # "前端測試遇到 Warning 就失敗" is done, the frontend tests will fail on warnings, and only
        # the call to print_node_warnings will need to stay.
        #
        # React's warnings, such as one about an update not wrapped in `act()`, go to stderr.
        # Vitest prints what a test writes to stderr below a line that starts with "stderr | ", and
        # colors that line even without a terminal. The text below it may contain blank lines, and
        # ends at the result line of the next test file, the next "stdout | " or "stderr | " line,
        # or the summary. When a test calls an API that jsdom does not implement, such as a
        # canvas's `getContext()`, jsdom prints a line that starts with "Not implemented: ",
        # outside any "stderr | " block.
        vitest)
            sed $'s/\033\\[[0-9;]*m//g' "$output" | awk '
                /^stderr \| / { in_block = 1; print; next }
                /^stdout \| / || /^ +(✓|×|↓|❯) / || /^ Test Files / { in_block = 0; next }
                /^Not implemented: / || in_block { print }
            '
            print_node_warnings "$output"
            ;;
        # These fail on any problem they find, so a pass has no warnings to print.
        actionlint | shellcheck) ;;
        *)
            print_in_color "$RED" " ✗ print_check_warnings does not list the check '$check'." >&2
            exit 1
            ;;
    esac
}

# Node prints a warning, such as a DeprecationWarning, on a line that starts with
# "(node:<process id>) ".
print_node_warnings() {
    grep -E '^\(node:[0-9]+\) ' "$1" || true
}

print_pytest_warnings() {
    sed -n '/=\{3,\} warnings summary =\{3,\}/,/^-- Docs: /p' "$1"
}

run_check() {
    case "$1" in
        codespell)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server codespell --config=.codespellrc
            ;;
        ruff)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server ruff check ./api-server/ ./scheduler/ ./scripts/sdd/ --config=./api-server/ruff.toml --no-cache
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
              api-server ruff format --check ./api-server/ ./scheduler/ ./scripts/sdd/ --config=./api-server/ruff.toml --no-cache
            ;;
        prettier)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run format:check
            ;;
        stylelint)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              frontend npm run lint:style
            ;;
        vitest)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              frontend npm test -- --run
            ;;
        pytest)
            docker compose -f compose.dev.yaml --progress quiet run --rm api-server pytest
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
              -v "$PWD/scheduler:/scheduler:ro" -w /scheduler scheduler pytest
            ;;
        scenarios)
            bash ./scripts/dev/check-scenarios.sh
            ;;
        eslint)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run lint
            ;;
        actionlint)
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps actionlint
            ;;
        zizmor)
            # Unlike CI, this passes no GitHub token, so that the developer's token never enters the
            # container. Without one, zizmor can run only the audits that make no GitHub API
            # requests, and CI runs the rest. --offline turns on offline mode explicitly; without
            # it, zizmor falls back to offline mode anyway and warns about it on every run. With
            # --strict-collection, zizmor fails on a file that it cannot parse, instead of skipping
            # it with a warning.
            docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps zizmor --offline --strict-collection .
            ;;
        shellcheck)
            bash ./scripts/dev/lint-shell.sh
            ;;
        *)
            print_in_color "$RED" " ✗ run_check has no way to run the check '$1'." >&2
            exit 1
            ;;
    esac
}

# Each check gets one line. Below it, the loop prints the whole output of a check that fails, and
# the warnings of a check that passes with warnings. The key of a check that reports warnings is
# not added to the passed keys, which makes every later run repeat the check and show the warnings
# until someone fixes them.
warned=""
for check in $to_run; do
    label="$(set -e; print_check_label "$check")"
    output="$work_directory/$check.output"
    printf '%s%s%s' "$BLUE" "$label" "$RESET"
    # `if` and `||` would make bash ignore `set -e` in the check, so the check runs as a plain
    # command, in a subshell that turns `set -e` back on. The `set +e` around it keeps a failing
    # check from ending the script before its output is printed.
    set +e
    (set -e; run_check "$check") > "$output" 2>&1
    status=$?
    set -e
    clear_current_line
    if [ "$status" -ne 0 ]; then
        print_in_color "$RED" "$label ✗"
        cat "$output"
        exit "$status"
    fi
    warnings="$(set -e; print_check_warnings "$check" "$output")"
    if [ -n "$warnings" ]; then
        print_in_color "$YELLOW" "$label ⚠"
        printf '%s\n' "$warnings"
        warned="$warned $check"
    else
        print_in_color "$GREEN" "$label ✔"
        record_pass "$check"
    fi
done
if [ -n "$to_run" ]; then
    echo
fi

if [ -n "$warned" ]; then
    warned="${warned# }"
    print_in_color "$YELLOW" " ⚠ No check failed, but some reported warnings: ${warned// /, }"
elif [ -z "$skipped" ] && [ -z "$already_passed" ]; then
    print_in_color "$GREEN" " ✔ All tests passed"
else
    print_in_color "$GREEN" " ✔ All selected checks passed"
fi
if [ -n "$skipped" ]; then
    skipped="${skipped# }"
    print_in_color "$YELLOW" "   Not selected by ONLY or SKIP: ${skipped// /, }"
fi
if [ -n "$already_passed" ]; then
    already_passed="${already_passed# }"
    print_in_color "$YELLOW" "   Already passed with the same inputs, so not run: ${already_passed// /, } (FORCE=1 runs them anyway)"
fi
