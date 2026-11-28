#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

# No require_triggered_by_make: the pre-push hook also runs this script, outside make.

load_env_vars
check_env dev

# Outside make, stdin is git's ref list, so `docker compose exec` must not allocate a
# TTY; under make, the TTY keeps colors.
T=""
if [ -z "${MAKELEVEL:-}" ]; then
    T="-T"
fi

printf "${BLUE}Running codespell...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
  api-server codespell --config=.codespellrc
printf "Passed!\n\n"

printf "${BLUE}Running Ruff...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
  api-server ruff check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
docker compose -f compose.dev.yaml --progress quiet run $T --rm -v "$(pwd):/app:ro" \
  api-server ruff format --check ./api-server/ ./scheduler/ --config=./api-server/ruff.toml --no-cache
printf "\n"

printf "${BLUE}Running Prettier...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm frontend npm run format:check
printf "\n"

printf "${BLUE}Running Stylelint...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm --no-deps \
  frontend npm run lint:style
printf "Passed!\n\n"

printf "${BLUE}Running frontend tests...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm --no-deps \
  frontend npm test -- --run
printf "\n"

printf "${BLUE}Running Pytest...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm api-server pytest
printf "\n"

printf "${BLUE}Checking spec scenarios...${RESET}\n"
bash ./scripts/dev/check-scenarios.sh
printf "\n"

printf "${BLUE}Running ESLint...${RESET}\n"
docker compose -f compose.dev.yaml --progress quiet run $T --rm frontend npm run lint

printf "${GREEN} ✔ All tests passed${RESET}\n"
