#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

load_env_vars
check_env dev

frontend_report=$(mktemp)
trap 'rm -f "$frontend_report"' EXIT

# With --throw-deprecation, a Node script fails as soon as it calls a deprecated API, so the
# branch has to fix the call. CI runs the scripts the same way.
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/workspace:ro" \
  frontend node --throw-deprecation --test /workspace/scripts/sdd/frontend_scenarios.test.cjs
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/workspace:ro" \
  frontend node --throw-deprecation /workspace/scripts/sdd/frontend_scenarios.cjs /app > "$frontend_report"
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps -v "$PWD:/app:ro" \
  -v "$frontend_report:/frontend-scenarios.json:ro" -e PYTHONDONTWRITEBYTECODE=1 \
  api-server sh -c 'pytest -q scripts/sdd && python scripts/sdd/check_scenarios.py --frontend-report /frontend-scenarios.json --allow-untested-scenarios'
