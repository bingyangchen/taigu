#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
service="${1:-}"
validate_service "$service"
load_env_vars
clear_screen

deployment_environment="${ENV:?Set ENV=dev or prod in .env or environment}"
if [ "$deployment_environment" = "prod" ]; then
    IMAGE_TAG="$(set -e; resolve_prod_image_tag)"
    export IMAGE_TAG
fi

# db and redis use exec instead of run: a new container would not run the postgres or
# redis server, so psql and redis-cli in it would have no local server to connect to.
if [ "$service" = "db" ]; then
    docker compose -f "compose.$deployment_environment.yaml" --progress quiet exec "$service" bash
elif [ "$service" = "redis" ]; then
    docker compose -f "compose.$deployment_environment.yaml" --progress quiet exec "$service" sh
else
    docker compose -f "compose.$deployment_environment.yaml" --progress quiet run --rm "$service" bash
fi
