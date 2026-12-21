#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars
clear_screen

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    IMAGE_TAG="$(set -e; resolve_prod_image_tag)"
    export IMAGE_TAG
fi

docker compose -f "compose.$deployment_environment.yaml" --progress quiet run --rm api-server python manage.py shell
