#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    IMAGE_TAG="$(set -e; resolve_prod_image_tag)"
    export IMAGE_TAG
else
    ensure_dev_images_are_current
fi

file_name="compose.$deployment_environment.yaml"
docker compose -f "$file_name" up -d --force-recreate

print_in_color "$GREEN" " ✔ All services restarted"
