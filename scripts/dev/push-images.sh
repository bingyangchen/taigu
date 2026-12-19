#! /usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars

target_env="${1:-}"
validate_environment "$target_env"

echo "$DOCKER_ACCESS_TOKEN" | docker login --username "$DOCKER_USERNAME" --password-stdin

if [ "$target_env" == "prod" ]; then
    tag="$(set -e; resolve_prod_image_tag)"
    local_images=("$DOCKER_USERNAME/api-server:$tag" "$DOCKER_USERNAME/scheduler:$tag")
else
    local_images=("$DOCKER_USERNAME/api-server:$target_env" "$DOCKER_USERNAME/frontend:$target_env" "$DOCKER_USERNAME/scheduler:$target_env")
fi

for image in "${local_images[@]}"; do
    if ! docker image inspect "$image" >/dev/null 2>&1; then
        print_in_color "$RED" " ✗ Image $image does not exist" >&2
        exit 1
    fi
done

for image in "${local_images[@]}"; do
    docker push "$image"
done

print_in_color "$GREEN" " ✔ All images pushed to the registry"
