#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars

target_env="${1:-}"
validate_environment "$target_env"

if [ "$target_env" == "prod" ]; then
    require_clean_working_tree
    if [ -z "${IMAGE_TAG:-}" ]; then
        require_head_is_main
    fi
    tag="$(set -e; resolve_prod_image_tag)"
    print_in_color "$BLUE" "Production image tag: ${tag}"
    echo "Building api-server..."
    docker build -t "$DOCKER_USERNAME/api-server:$tag" --target final \
        --build-arg ENVIRONMENT="$target_env" --platform linux/amd64 ./api-server

    echo "Building scheduler..."
    docker build -t "$DOCKER_USERNAME/scheduler:$tag" --target final \
        --build-arg DOCKER_USERNAME="$DOCKER_USERNAME" \
        --build-arg API_SERVER_IMAGE_TAG="$tag" --platform linux/amd64 ./scheduler

    echo "Building backup..."
    docker build -t "$DOCKER_USERNAME/backup:$tag" --target final \
        --platform linux/amd64 ./backup
else
    # Made before building anything, so that a Dockerfile that print_dev_image_inputs cannot
    # read stops the build before it starts.
    api_server_inputs_hash="$(set -e; make_dev_image_inputs_hash api-server)"
    frontend_inputs_hash="$(set -e; make_dev_image_inputs_hash frontend)"
    scheduler_inputs_hash="$(set -e; make_dev_image_inputs_hash scheduler)"
    backup_inputs_hash="$(set -e; make_dev_image_inputs_hash backup)"
    # A build argument read from a file must also be listed in print_dev_image_inputs in
    # scripts/common.sh, so that changing the file rebuilds the image.
    node_version="$(cat frontend/.node-version)"
    platform="linux/$(uname -m)"
    echo "Building api-server..."
    docker build -t "$DOCKER_USERNAME/api-server:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$api_server_inputs_hash" \
        --build-arg ENVIRONMENT="$target_env" --platform "$platform" ./api-server

    echo "Building frontend..."
    docker build -t "$DOCKER_USERNAME/frontend:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$frontend_inputs_hash" \
        --build-arg NODE_VERSION="$node_version" --platform "$platform" ./frontend

    echo "Building scheduler..."
    docker build -t "$DOCKER_USERNAME/scheduler:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$scheduler_inputs_hash" \
        --build-arg DOCKER_USERNAME="$DOCKER_USERNAME" \
        --build-arg API_SERVER_IMAGE_TAG="$target_env" --platform "$platform" ./scheduler

    echo "Building backup..."
    docker build -t "$DOCKER_USERNAME/backup:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$backup_inputs_hash" \
        --platform "$platform" ./backup
fi

print_in_color "$GREEN" " ✔ All images built"
