#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/common.sh"

require_triggered_by_make
load_env_vars

target_env="${1:-}"
validate_environment "$target_env"

if [ "$target_env" == "prod" ]; then
    require_clean_working_tree
    if [ -z "${IMAGE_TAG:-}" ]; then
        require_head_is_main
    fi
    tag="$(resolve_prod_image_tag)"
    printf "${BLUE}Production image tag: ${tag}${RESET}\n"
    echo "Building api-server..."
    docker build -t "$DOCKER_USERNAME/api-server:$tag" --target final \
        --build-arg ENVIRONMENT="$target_env" --platform linux/amd64 ./api-server

    echo "Building scheduler..."
    docker build -t "$DOCKER_USERNAME/scheduler:$tag" --target final \
        --build-arg DOCKER_USERNAME="$DOCKER_USERNAME" \
        --build-arg API_SERVER_IMAGE_TAG="$tag" --platform linux/amd64 ./scheduler
else
    # A build argument read from a file must also be listed in print_dev_image_inputs in
    # scripts/common.sh, so that changing the file rebuilds the image.
    for image in "${DEV_IMAGES[@]}"; do
        check_dev_image_dockerfile "$image" || exit 1
    done
    arch=$(uname -m)
    echo "Building api-server..."
    docker build -t "$DOCKER_USERNAME/api-server:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$(make_dev_image_inputs_hash api-server)" \
        --build-arg ENVIRONMENT="$target_env" --platform linux/$arch ./api-server

    echo "Building frontend..."
    docker build -t "$DOCKER_USERNAME/frontend:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$(make_dev_image_inputs_hash frontend)" \
        --build-arg NODE_VERSION="$(cat frontend/.node-version)" \
        --platform linux/$arch ./frontend

    echo "Building scheduler..."
    docker build -t "$DOCKER_USERNAME/scheduler:$target_env" --target final \
        --label "$DEV_IMAGE_INPUTS_LABEL=$(make_dev_image_inputs_hash scheduler)" \
        --build-arg DOCKER_USERNAME="$DOCKER_USERNAME" \
        --build-arg API_SERVER_IMAGE_TAG="$target_env" --platform linux/$arch ./scheduler
fi

printf "${GREEN} ✔ All images built${RESET}\n"
