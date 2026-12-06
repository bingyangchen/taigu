#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

# No require_triggered_by_make: the pre-push hook also runs this script, outside make.

_CHECKS="codespell ruff prettier stylelint vitest pytest scenarios eslint"

print_usage_error() {
    printf "${RED} ✗ $1${RESET}\n" >&2
    printf "Usage: make test [ONLY=<checks>] [SKIP=<checks>]\n" >&2
    printf "<checks> is a comma-separated list of: ${_CHECKS// /, }\n" >&2
    exit 1
}

# Prints the checks in a comma-separated list, one per line, after validating each.
parse_check_list() {
    local check
    local -a checks
    IFS=',' read -ra checks <<< "$1"
    for check in "${checks[@]}"; do
        check="${check// /}"
        case " $_CHECKS " in
            *" $check "*) printf "%s\n" "$check" ;;
            *) print_usage_error "Unknown check: '$check'." ;;
        esac
    done
}

only=""
skip=""
for argument in "$@"; do
    case "$argument" in
        --only=?*) only="${argument#--only=}" ;;
        --skip=?*) skip="${argument#--skip=}" ;;
        *) print_usage_error "Unknown argument: '$argument'." ;;
    esac
done
if [ -n "$only" ] && [ -n "$skip" ]; then
    print_usage_error "Give ONLY or SKIP, not both."
fi

# Parse before running anything, so a typo fails at once instead of after minutes of checks.
listed=""
if [ -n "$only" ]; then
    listed="$(parse_check_list "$only")"
elif [ -n "$skip" ]; then
    listed="$(parse_check_list "$skip")"
fi
selected=""
skipped=""
for check in $_CHECKS; do
    is_listed=false
    if printf "%s\n" "$listed" | grep -qx "$check"; then
        is_listed=true
    fi
    if { [ -n "$only" ] && ! $is_listed; } || { [ -n "$skip" ] && $is_listed; }; then
        skipped="$skipped $check"
    else
        selected="$selected $check"
    fi
done

should_run() {
    case "$selected " in
        *" $1 "*) return 0 ;;
        *) return 1 ;;
    esac
}

load_env_vars
check_env dev

# Outside make, stdin is git's ref list, so `docker compose exec` must not allocate a
# TTY; under make, the TTY keeps colors.
T=""
if [ -z "${MAKELEVEL:-}" ]; then
    T="-T"
fi

if should_run codespell; then
    printf "${BLUE}Running codespell...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
      api-server codespell --config=.codespellrc
    printf "Passed!\n\n"
fi

if should_run ruff; then
    printf "${BLUE}Running Ruff...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
      api-server ruff check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
    docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
      api-server ruff format --check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
    printf "\n"
fi

if should_run prettier; then
    printf "${BLUE}Running Prettier...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm frontend npm run format:check
    printf "\n"
fi

if should_run stylelint; then
    printf "${BLUE}Running Stylelint...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm --no-deps \
      frontend npm run lint:style
    printf "Passed!\n\n"
fi

if should_run vitest; then
    printf "${BLUE}Running frontend tests...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm --no-deps \
      frontend npm test -- --run
    printf "\n"
fi

if should_run pytest; then
    printf "${BLUE}Running Pytest...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm api-server pytest
    printf "\n"
fi

if should_run scenarios; then
    printf "${BLUE}Checking spec scenarios...${RESET}\n"
    bash ./scripts/dev/check-scenarios.sh
    printf "\n"
fi

if should_run eslint; then
    printf "${BLUE}Running ESLint...${RESET}\n"
    docker compose -f compose.dev.yaml --progress quiet run $T --rm frontend npm run lint
fi

if [ -z "$skipped" ]; then
    printf "${GREEN} ✔ All tests passed${RESET}\n"
else
    skipped="${skipped# }"
    printf "${GREEN} ✔ All selected checks passed${RESET} ${YELLOW}(skipped: ${skipped// /, })${RESET}\n"
fi
