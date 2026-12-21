#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

load_env_vars
check_env dev

frontend_report=$(mktemp)
trap 'rm -f "$frontend_report"' EXIT

# Without a terminal, `node --test` reports in TAP, which puts "# " in front of what a test file
# prints to stderr, such as Node's warnings. The spec reporter prints it as is.
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/workspace:ro" \
  frontend node --test --test-reporter=spec /workspace/scripts/sdd/frontend_scenarios.test.cjs
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/workspace:ro" \
  frontend node /workspace/scripts/sdd/frontend_scenarios.cjs /app > "$frontend_report"
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
  -v "$frontend_report:/frontend-scenarios.json:ro" -e PYTHONDONTWRITEBYTECODE=1 \
  api-server sh -c 'pytest -q scripts/sdd && python scripts/sdd/check_scenarios.py --frontend-report /frontend-scenarios.json --allow-untested-scenarios'
