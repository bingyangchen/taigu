#!/usr/bin/env bash

WHITE='\033[0;37m'
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
RESET='\033[0m'

SERVICES=(api-server frontend reverse-proxy db redis scheduler)
DEPLOYMENT_ENVIRONMENTS=(dev prod)
# In the order scripts/build.sh builds them.
DEV_IMAGES=(api-server frontend scheduler)
DEV_IMAGE_INPUTS_LABEL="tw.taigu.dev-image-inputs"

require_triggered_by_make() {
    if [ -z "${MAKELEVEL:-}" ]; then
        printf "${YELLOW}This script can only be run from a Makefile.${RESET}\n"
        exit 1
    fi
}

load_env_vars() {
    if [ -f .env ]; then
        local line
        set -a
        while IFS= read -r line || [ -n "$line" ]; do
            case "$line" in
                ''|\#*)
                    continue
                    ;;
                *)
                    export "$line" 2>/dev/null || true
                    ;;
            esac
        done < .env
        set +a
    else
        printf "${YELLOW}Warning: .env file not found, using default values${RESET}\n"
    fi
}

check_env() {
    local environment="${ENV:-}"
    local expected_environment="${1:-}"
    if [ "$environment" != "$expected_environment" ]; then
        printf "${RED} ✗ This is a %s-only script, aborting...${RESET}\n" "$expected_environment" >&2
        exit 1
    fi
}

clear_screen() {
    clear && printf "\033[3J"
}

clear_current_line() {
    printf "\r\033[K"
}

clear_previous_line() {
    printf "\033[1A\r\033[K"
}

is_one_of() {
    local value="$1"
    local candidate
    shift
    for candidate in "$@"; do
        if [ "$value" == "$candidate" ]; then
            return 0
        fi
    done
    return 1
}

validate_service() {
    local service="${1:-}"
    if ! is_one_of "$service" "${SERVICES[@]}"; then
        printf "${RED} ✗ Error: '%s' is not a valid service.\nMust be one of: %s${RESET}\n" "$service" "${SERVICES[*]}" >&2
        exit 1
    fi
}

validate_environment() {
    local environment="${1:-}"
    local usage="${DEPLOYMENT_ENVIRONMENTS[*]}"
    if ! is_one_of "$environment" "${DEPLOYMENT_ENVIRONMENTS[@]}"; then
        printf "${RED} ✗ Usage: %s <%s>${RESET}\n" "$0" "${usage// /|}" >&2
        exit 1
    fi
}

require_clean_working_tree() {
    if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
        printf "${RED} ✗ Working directory has uncommitted changes. Commit or stash them first so the image tag matches its contents.${RESET}\n" >&2
        exit 1
    fi
}

require_head_is_main() {
    local main_sha
    main_sha="$(git rev-parse main 2>/dev/null || true)"
    if [ -z "$main_sha" ]; then
        printf "${RED} ✗ Cannot resolve the 'main' branch.${RESET}\n" >&2
        exit 1
    fi
    if [ "$(git rev-parse HEAD)" != "$main_sha" ]; then
        printf "${RED} ✗ Production images must be built from 'main'. Run 'git switch main' first.${RESET}\n" >&2
        exit 1
    fi
}

resolve_prod_image_tag() {
    local tag="${IMAGE_TAG:-}"
    if [ -z "$tag" ]; then
        tag=$(git rev-parse HEAD 2>/dev/null || true)
    fi
    if [ -z "$tag" ]; then
        printf "${RED} ✗ Set IMAGE_TAG=<full git SHA> (not via .env)${RESET}\n" >&2
        exit 1
    fi
    echo "$tag"
}

# Prints a hash of the paths and contents of the files that git does not ignore under the given
# pathspecs.
make_files_hash() {
    local file
    local files
    files="$(
        git ls-files -z --cached --others --exclude-standard --deduplicate -- "$@" |
            while IFS= read -r -d '' file; do
                # A tracked file deleted from the working tree is still listed.
                if [ -f "$file" ]; then
                    printf '%s\n' "$file"
                fi
            done |
            LC_ALL=C sort
    )"
    if [ -z "$files" ]; then
        printf '' | git hash-object --stdin
        return
    fi
    paste <(printf '%s\n' "$files") <(printf '%s\n' "$files" | git hash-object --stdin-paths) |
        git hash-object --stdin
}

# Prints the files that the build of a dev image reads, except what `COPY . .` copies: the dev
# containers read those files from compose.dev.yaml's mounts instead.
print_dev_image_inputs() {
    local image="$1"
    printf '%s\n' "$image/Dockerfile" scripts/build.sh
    # Every source that a COPY before the last RUN names, other than another stage: a RUN can
    # build from those. The files copied after it only ship as source, and compose.dev.yaml mounts
    # each of them over its copy in dev.
    awk -v directory="$image/" '
        toupper($1) == "RUN" { last_run = NR }
        toupper($1) == "COPY" && $0 !~ /--from=/ {
            first = 2
            while (first <= NF && $first ~ /^--/) first++
            for (i = first; i < NF; i++) sources[NR] = sources[NR] " " directory $i
        }
        END {
            for (line in sources) {
                if (line + 0 < last_run) {
                    count = split(sources[line], paths, " ")
                    for (i = 1; i <= count; i++) print paths[i]
                }
            }
        }
    ' "$image/Dockerfile"
    case "$image" in
        # scripts/build.sh reads it into a build argument.
        frontend) echo frontend/.node-version ;;
        # The scheduler image builds on the api-server image.
        scheduler) print_dev_image_inputs api-server ;;
    esac
}

# Fails on the Dockerfile syntax that print_dev_image_inputs cannot read, which would make it miss
# inputs and leave a stale image passing as current: ADD, a COPY in JSON form, over several lines,
# or with a heredoc, and any mount but a cache, tmpfs, secret, or ssh one, since it may read the
# build context.
check_dev_image_dockerfile() {
    awk '
        {
            instruction = toupper($1)
            arguments = $0
            sub(/^[[:space:]]*[^[:space:]]+[[:space:]]+/, "", arguments)
            while (arguments ~ /^--[^[:space:]]+[[:space:]]+/) {
                sub(/^--[^[:space:]]+[[:space:]]+/, "", arguments)
            }
        }
        instruction == "ADD" ||
            (instruction == "COPY" && (arguments ~ /^\[/ || $0 ~ /\\[[:space:]]*$/ || $0 ~ /<</)) ||
            reads_context_mount($0) {
            printf "%s:%d: print_dev_image_inputs in scripts/common.sh cannot read this line.\n", FILENAME, NR > "/dev/stderr"
            unsupported = 1
        }
        END { exit unsupported }
        function reads_context_mount(line, mount) {
            while (match(line, /--mount=[^[:space:]]*/)) {
                mount = substr(line, RSTART, RLENGTH)
                if (mount !~ /type=(cache|tmpfs|secret|ssh)/) return 1
                line = substr(line, RSTART + RLENGTH)
            }
            return 0
        }
    ' "$1/Dockerfile"
}

make_dev_image_inputs_hash() {
    local -a inputs=()
    local input
    while IFS= read -r input; do
        inputs+=("$input")
    done < <(print_dev_image_inputs "$1")
    make_files_hash "${inputs[@]}"
}

# Rebuilds the dev images when any of them was built from inputs other than the current ones,
# such as on another branch or before a lockfile changed.
ensure_dev_images_are_current() {
    local image
    local built_from
    local stale_images=""
    for image in "${DEV_IMAGES[@]}"; do
        check_dev_image_dockerfile "$image" || exit 1
        built_from="$(docker image inspect \
            --format "{{ index .Config.Labels \"$DEV_IMAGE_INPUTS_LABEL\" }}" \
            "$DOCKER_USERNAME/$image:dev" 2>/dev/null || true)"
        if [ "$built_from" != "$(make_dev_image_inputs_hash "$image")" ]; then
            stale_images="$stale_images $image"
        fi
    done
    if [ -n "$stale_images" ]; then
        printf "${BLUE}Rebuilding the dev images, since these do not match their inputs:%s${RESET}\n" \
            "$stale_images"
        bash ./scripts/build.sh dev
    fi
}
