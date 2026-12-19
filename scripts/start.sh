#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/common.sh"

require_triggered_by_make
load_env_vars

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    export IMAGE_TAG="$(resolve_prod_image_tag)"
else
    ensure_dev_images_are_current
fi

file_name="compose.$deployment_environment.yaml"
docker compose -f "$file_name" up -d

if [ "$deployment_environment" = "dev" ]; then
  xdg-open https://local.taigu.tw 2>/dev/null || open https://local.taigu.tw 2>/dev/null || echo "Please open https://local.taigu.tw in your browser"
fi
