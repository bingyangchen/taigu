#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env dev

subcommand="${1:?Pass seed or clear}"
docker compose -f compose.dev.yaml run --rm api-server python manage.py dev_test_account_data "$subcommand"
