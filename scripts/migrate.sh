#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars

expected_env="${1:-}"
if [ -n "$expected_env" ]; then
    check_env "$expected_env"
fi

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    IMAGE_TAG="$(set -e; resolve_prod_image_tag)"
    export IMAGE_TAG
fi

docker compose -f "compose.$deployment_environment.yaml" run --rm api-server python manage.py migrate --noinput

print_in_color "$GREEN" " ✔ Database migrations applied"
