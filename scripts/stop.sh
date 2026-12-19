#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    IMAGE_TAG="$(set -e; resolve_prod_image_tag)"
    export IMAGE_TAG
fi

file_name="compose.$deployment_environment.yaml"
# Without it, `down` leaves services that only a profile starts, such as `make tunnel`'s cloudflared.
docker compose -f "$file_name" --profile "*" down -t 0
