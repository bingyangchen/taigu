#!/usr/bin/env bash
# The functions below rely on these options, which every script that sources this file sets too.
set -euo pipefail

RED=$'\033[0;31m'
GREEN=$'\033[0;32m'
YELLOW=$'\033[0;33m'
BLUE=$'\033[0;34m'
RESET=$'\033[0m'

SERVICES=(api-server frontend reverse-proxy db redis scheduler)
DEPLOYMENT_ENVIRONMENTS=(dev prod)
# In the order scripts/build.sh builds them.
DEV_IMAGES=(api-server frontend scheduler)
DEV_IMAGE_INPUTS_LABEL="tw.taigu.dev-image-inputs"
# The shell scripts that scripts/dev/lint-shell.sh checks.
SHELL_SCRIPT_PATHSPECS=('*.sh' scripts/dev/git-hooks)

# By default git quotes a path that has non-ASCII characters, such as a Chinese file name under
# design/, and the scripts would then not find the file. These variables make git print paths as
# they are. The setting goes after those that GIT_CONFIG_COUNT already holds, so they still apply.
git_config_index="${GIT_CONFIG_COUNT:-0}"
export "GIT_CONFIG_KEY_$git_config_index=core.quotePath" "GIT_CONFIG_VALUE_$git_config_index=false"
export GIT_CONFIG_COUNT="$((git_config_index + 1))"

# Prints the text in the color, such as "$GREEN", and then a line break.
print_in_color() {
    printf '%s%s%s\n' "$1" "$2" "$RESET"
}

require_triggered_by_make() {
    if [ -z "${MAKELEVEL:-}" ]; then
        print_in_color "$YELLOW" "This script can only be run from a Makefile."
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
                    # shellcheck disable=SC2163 # The line is a whole KEY=value pair.
                    export "$line" 2>/dev/null || true
                    ;;
            esac
        done < .env
        set +a
    else
        print_in_color "$YELLOW" "Warning: .env file not found, using default values"
    fi
}

check_env() {
    local environment="${ENV:-}"
    local expected_environment="${1:-}"
    if [ "$environment" != "$expected_environment" ]; then
        print_in_color "$RED" " ✗ This is a $expected_environment-only script, aborting..." >&2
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
    # shellcheck disable=SC2310 # is_one_of only compares strings, so nothing in it can fail.
    if ! is_one_of "$service" "${SERVICES[@]}"; then
        print_in_color "$RED" " ✗ Error: '$service' is not a valid service." >&2
        print_in_color "$RED" "Must be one of: ${SERVICES[*]}" >&2
        exit 1
    fi
}

validate_environment() {
    local environment="${1:-}"
    local usage="${DEPLOYMENT_ENVIRONMENTS[*]}"
    # shellcheck disable=SC2310 # is_one_of only compares strings, so nothing in it can fail.
    if ! is_one_of "$environment" "${DEPLOYMENT_ENVIRONMENTS[@]}"; then
        print_in_color "$RED" " ✗ Usage: $0 <${usage// /|}>" >&2
        exit 1
    fi
}

require_clean_working_tree() {
    local changes
    changes="$(git status --porcelain)"
    if [ -n "$changes" ]; then
        print_in_color "$RED" " ✗ Working directory has uncommitted changes. Commit or stash them first so the image tag matches its contents." >&2
        exit 1
    fi
}

require_head_is_main() {
    local main_sha
    local head_sha
    main_sha="$(git rev-parse main 2>/dev/null || true)"
    if [ -z "$main_sha" ]; then
        print_in_color "$RED" " ✗ Cannot resolve the 'main' branch." >&2
        exit 1
    fi
    head_sha="$(git rev-parse HEAD)"
    if [ "$head_sha" != "$main_sha" ]; then
        print_in_color "$RED" " ✗ Production images must be built from 'main'. Run 'git switch main' first." >&2
        exit 1
    fi
}

resolve_prod_image_tag() {
    local tag="${IMAGE_TAG:-}"
    if [ -z "$tag" ]; then
        tag=$(git rev-parse HEAD 2>/dev/null || true)
    fi
    if [ -z "$tag" ]; then
        print_in_color "$RED" " ✗ Set IMAGE_TAG=<full git SHA> (not via .env)" >&2
        exit 1
    fi
    echo "$tag"
}

# Prints the paths of the files under the given pathspecs that git does not ignore, one per line
# and sorted, so that the order does not depend on how git lists them.
print_files() {
    local file
    git ls-files -z --cached --others --exclude-standard --deduplicate -- "$@" |
        while IFS= read -r -d '' file; do
            # A tracked file deleted from the working tree is still listed.
            if [ -f "$file" ]; then
                printf '%s\n' "$file"
            fi
        done |
        LC_ALL=C sort
}

# Prints a hash of the paths and contents of the files that print_files lists.
make_files_hash() {
    local paths
    local hashes
    paths="$(set -e; print_files "$@")"
    if [ -z "$paths" ]; then
        git hash-object --stdin < /dev/null
        return
    fi
    hashes="$(git hash-object --stdin-paths <<< "$paths")"
    paste <(printf '%s\n' "$paths") <(printf '%s\n' "$hashes") | git hash-object --stdin
}

# Prints the files that the dev image is built from. A missed file would let a stale image pass as
# current, so it fails on the Dockerfile lines it cannot read: ADD; a COPY in JSON form, split over
# several lines, or with a heredoc; and a mount other than cache, tmpfs, secret, or ssh, which may
# read the build context.
print_dev_image_inputs() {
    local image="$1"
    local copied
    # Every source that a COPY before the last RUN names, other than another stage: a RUN can
    # build from those. The files copied after it only ship as source, and compose.dev.yaml mounts
    # each of them over its copy in dev.
    copied="$(awk -v directory="$image/" '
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
        instruction == "RUN" { last_run = NR }
        instruction == "COPY" && $0 !~ /--from=/ {
            count = split(arguments, sources, /[[:space:]]+/)
            for (i = 1; i < count; i++) copied[NR] = copied[NR] " " directory sources[i]
        }
        END {
            if (unsupported) exit 1
            for (line in copied) {
                if (line + 0 < last_run) {
                    count = split(copied[line], paths, " ")
                    for (i = 1; i <= count; i++) print paths[i]
                }
            }
        }
        function reads_context_mount(line, mount) {
            while (match(line, /--mount=[^[:space:]]*/)) {
                mount = substr(line, RSTART, RLENGTH)
                if (mount !~ /type=(cache|tmpfs|secret|ssh)/) return 1
                line = substr(line, RSTART + RLENGTH)
            }
            return 0
        }
    ' "$image/Dockerfile")"
    printf '%s\n' "$image/Dockerfile" scripts/build.sh
    if [ -n "$copied" ]; then
        printf '%s\n' "$copied"
    fi
    case "$image" in
        # scripts/build.sh reads it into a build argument.
        frontend) echo frontend/.node-version ;;
        # The scheduler image builds on the api-server image.
        scheduler) print_dev_image_inputs api-server ;;
    esac
}

make_dev_image_inputs_hash() {
    local listed
    local input
    local -a inputs=()
    listed="$(set -e; print_dev_image_inputs "$1")"
    while IFS= read -r input; do
        inputs+=("$input")
    done <<< "$listed"
    make_files_hash "${inputs[@]}"
}

# Rebuilds the dev images when any of them was built from inputs other than the current ones,
# such as on another branch or before a lockfile changed.
ensure_dev_images_are_current() {
    local image
    local built_from
    local inputs_hash
    local stale_images=""
    for image in "${DEV_IMAGES[@]}"; do
        # Empty for an image that does not exist or has no label, which then counts as stale.
        built_from="$(docker image inspect \
            --format "{{ index .Config.Labels \"$DEV_IMAGE_INPUTS_LABEL\" }}" \
            "$DOCKER_USERNAME/$image:dev" 2>/dev/null || true)"
        inputs_hash="$(set -e; make_dev_image_inputs_hash "$image")"
        if [ "$built_from" != "$inputs_hash" ]; then
            stale_images="$stale_images $image"
        fi
    done
    if [ -n "$stale_images" ]; then
        print_in_color "$BLUE" "Rebuilding the dev images, since these do not match their inputs:$stale_images"
        bash ./scripts/build.sh dev
    fi
}
