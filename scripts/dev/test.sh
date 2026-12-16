#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make

CHECKS=(codespell ruff prettier stylelint vitest pytest scenarios eslint actionlint zizmor)

abort_with_usage() {
    printf "${RED} ✗ %s${RESET}\n" "$1" >&2
    printf "Usage: make test [ONLY=<checks>] [SKIP=<checks>]\n" >&2
    printf "<checks> is a comma-separated list of: %s\n" "${CHECKS[*]}" >&2
    exit 1
}

validate_check() {
    if ! is_one_of "$1" "${CHECKS[@]}"; then
        abort_with_usage "Unknown check: '$1'."
    fi
}

mode=""

# Padded with spaces so that should_run can match a whole name with " $1 ".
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
        *) abort_with_usage "Unknown argument: '$argument'." ;;
    esac
done

should_run() {
    local is_listed=false
    case "$listed" in
        *" $1 "*) is_listed=true ;;
    esac
    case "$mode" in
        only) $is_listed ;;
        skip) ! $is_listed ;;
        *) true ;;
    esac
}

selected=""
skipped=""
for check in "${CHECKS[@]}"; do
    if should_run "$check"; then
        selected="$selected $check"
    else
        skipped="$skipped $check"
    fi
done
if [ -z "$selected" ]; then
    abort_with_usage "SKIP leaves no check to run."
fi

load_env_vars
check_env dev

if should_run codespell; then
    printf "${BLUE}Running codespell...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$(pwd):/app:ro" \
      api-server codespell --config=.codespellrc
    printf "Passed!\n\n"
fi

if should_run ruff; then
    printf "${BLUE}Running Ruff...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$(pwd):/app:ro" \
      api-server ruff check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$(pwd):/app:ro" \
      api-server ruff format --check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
    printf "\n"
fi

if should_run prettier; then
    printf "${BLUE}Running Prettier...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run format:check
    printf "\n"
fi

if should_run stylelint; then
    printf "${BLUE}Running Stylelint...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
      frontend npm run lint:style
    printf "Passed!\n\n"
fi

if should_run vitest; then
    printf "${BLUE}Running frontend tests...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
      frontend npm test -- --run
    printf "\n"
fi

if should_run pytest; then
    printf "${BLUE}Running Pytest...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm api-server pytest
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps \
      -v "$(pwd)/scheduler:/scheduler:ro" -w /scheduler scheduler pytest
    printf "\n"
fi

if should_run scenarios; then
    printf "${BLUE}Checking spec scenarios...${RESET}\n"
    bash ./scripts/dev/check-scenarios.sh
    printf "\n"
fi

if should_run eslint; then
    printf "${BLUE}Running ESLint...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps frontend npm run lint
fi

if should_run actionlint; then
    printf "${BLUE}Running actionlint...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps actionlint
    printf "Passed!\n\n"
fi

if should_run zizmor; then
    printf "${BLUE}Running zizmor...${RESET}\n"
    # Offline, so that no GitHub token of the developer's reaches the container. CI also runs
    # the audits that need the GitHub API.
    docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps zizmor --offline .
    printf "\n"
fi

if [ -z "$skipped" ]; then
    printf "${GREEN} ✔ All tests passed${RESET}\n"
else
    skipped="${skipped# }"
    printf "${GREEN} ✔ All selected checks passed${RESET} ${YELLOW}(skipped: %s)${RESET}\n" "${skipped// /, }"
fi
