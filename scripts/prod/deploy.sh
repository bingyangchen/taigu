#!/usr/bin/env bash
#
# See "後端的自動部署" in docs/specs/architecture/deployment.md for what this script does and why it
# runs from a copy outside the working tree. That is also why it sources nothing from the
# repo. Run it as the account that owns the repo, the way the SSM document in aws/ and the
# manual command in docs/guides/operations.md do.
#
# The workflow log is public, so never print .env values or other credentials, and never use
# `set -x`. Keep the output short as well, since SSM returns only its first 24,000
# characters. See docs/plans/archive/0025-backend-auto-deploy.md.

set -euo pipefail

# SSM returns stdout and stderr separately. Send errors to stdout so that the log shows each
# one next to the step that caused it.
exec 2>&1

readonly COMPOSE_FILE="compose.prod.yaml"
# Keep the lock wait, a normal run, and the limits of the steps from the container restart
# on, rollback included, under the SSM document's timeoutSeconds. See "後端的自動部署" in
# docs/specs/architecture/deployment.md.
readonly LOCK_WAIT_SECONDS=600
# The api-server healthcheck in compose.prod.yaml marks it unhealthy within about 75 seconds.
# `up` applies this limit to each of its waits separately, once per level of depends_on and
# once more for --wait (tested with Docker Compose v5.5.0).
readonly UP_WAIT_SECONDS=90
# scheduler has no healthcheck in compose.prod.yaml. If main.py fails at startup, for example
# on a bad import, the container stops or restarts within this time.
readonly SCHEDULER_SETTLE_SECONDS=30
readonly HEALTH_CHECK_ATTEMPTS=10
readonly HEALTH_CHECK_TIMEOUT_SECONDS=5
readonly HEALTH_CHECK_INTERVAL_SECONDS=3
readonly BACKUP_DIR="$HOME/deploy-backups"
readonly BACKUPS_KEPT=3
readonly FULL_SHA_PATTERN='^[0-9a-f]{40}$'

log() {
    printf '%s\n' "$*"
}

exit_with_usage() {
    log "Usage: deploy.sh [--skip-older] <full SHA of a commit on origin/main>"
    exit 2
}

fail_before_changes() {
    log "✗ Deploy failed: $*"
    exit 1
}

get_env_value() {
    sed -n "s/^$1=//p" .env | tail -n 1
}

# Always pass the commit, and don't call the repo's make targets or scripts instead: on
# commits older than this script, they set the image tag from `git rev-parse main`. See
# docs/plans/archive/0025-backend-auto-deploy.md.
compose_at() {
    local commit="$1"
    shift
    IMAGE_TAG="$commit" docker compose -f "$COMPOSE_FILE" "$@"
}

skip_older=false
target=""
while [ $# -gt 0 ]; do
    case "$1" in
        --skip-older) skip_older=true ;;
        -*) exit_with_usage ;;
        *)
            [ -z "$target" ] || exit_with_usage
            target="$1"
            ;;
    esac
    shift
done
[[ "$target" =~ $FULL_SHA_PATTERN ]] || exit_with_usage

repository_root="$(git rev-parse --show-toplevel)"
cd "$repository_root"
[ -f .env ] || fail_before_changes "$PWD/.env does not exist"
environment="$(set -e; get_env_value ENV)"
[ "$environment" = "prod" ] || fail_before_changes "ENV in .env is not prod"

# Deploys from SSM and manual deploys both take this lock, so they never run at once.
exec 9>"$(git rev-parse --git-path deploy.lock)"
if ! flock --nonblock 9; then
    log "Waiting for the deploy that is running to finish..."
    flock --wait "$LOCK_WAIT_SECONDS" 9 || fail_before_changes "another deploy is still running"
fi

changes="$(git status --porcelain --untracked-files=no)"
[ -z "$changes" ] || fail_before_changes "the working tree has uncommitted changes"

if ! git cat-file -e "$target^{commit}" 2>/dev/null ||
    ! git merge-base --is-ancestor "$target" origin/main; then
    fail_before_changes "$target is not on origin/main"
fi

previous=""
api_server_containers="$(set -e; compose_at "$target" ps -aq api-server)"
deployed_container="${api_server_containers%%$'\n'*}"
if [ -n "$deployed_container" ]; then
    # `docker compose ps --format '{{.Image}}'` prints an image ID instead once the tag points
    # to a newer image (tested with Docker Compose v5.5.0).
    deployed_image="$(docker inspect --format '{{.Config.Image}}' "$deployed_container")"
    previous="${deployed_image##*:}"
    if ! [[ "$previous" =~ $FULL_SHA_PATTERN ]]; then
        log "The api-server container runs $deployed_image, which is not the image of a commit."
        previous=""
    fi
fi
if [ -n "$previous" ]; then
    log "Deployed commit: $previous"
else
    log "No deployed commit found: a failed deploy will not return to any commit."
fi

if $skip_older && [ -n "$previous" ] && [ "$target" != "$previous" ] &&
    git merge-base --is-ancestor "$target" "$previous" 2>/dev/null; then
    log "✔ Skipped: $target was merged into main before the deployed commit $previous."
    exit 0
fi

docker_username="$(set -e; get_env_value DOCKER_USERNAME)"
docker_access_token="$(set -e; get_env_value DOCKER_ACCESS_TOKEN)"
printf '%s' "$docker_access_token" |
    docker login --username "$docker_username" --password-stdin >/dev/null ||
    fail_before_changes "could not log in to Docker Hub"

containers_replaced=false

# Leaves migrations applied. "上線順序與 Migration" in docs/specs/architecture/deployment.md says why.
roll_back() {
    trap - ERR
    set +e
    # With set -E, the ERR trap also fires in command substitutions and pipelines. Leave the
    # rollback to the main shell, which fails right after the subshell.
    if [ "$BASH_SUBSHELL" -gt 0 ]; then
        exit 1
    fi
    log "✗ Deploy of $target failed."
    if [ -z "$previous" ]; then
        exit 1
    fi
    log "Returning to $previous..."
    if ! git checkout --quiet --detach "$previous"; then
        log "✗ Could not switch the repo back to $previous."
        exit 1
    fi
    # shellcheck disable=SC2310 # roll_back has already turned set -e off.
    if $containers_replaced && ! compose_at "$previous" up --detach --force-recreate \
        --wait --wait-timeout "$UP_WAIT_SECONDS"; then
        log "✗ Could not start the containers of $previous."
        exit 1
    fi
    log "Returned to $previous."
    exit 1
}

fail_and_roll_back() {
    log "✗ $*"
    roll_back
}

trap roll_back ERR
set -E

log "==> Switching the repo to $target"
git checkout --quiet --detach "$target"

log "==> Pulling images"
compose_at "$target" pull --quiet

migration_plan="$(set -e; compose_at "$target" run --rm api-server python manage.py showmigrations --plan)"
if grep -q '^\[ \]' <<<"$migration_plan"; then
    log "==> Backing up the database"
    mkdir -p "$BACKUP_DIR"
    backup="$BACKUP_DIR/$(date +%Y%m%d-%H%M%S)-$target.dump"
    compose_at "$target" exec -T db \
        sh -c 'pg_dump --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --format=custom' \
        >"$backup.partial"
    mv "$backup.partial" "$backup"
    # Names start with a timestamp, so the glob lists them oldest first.
    backups=("$BACKUP_DIR"/*.dump)
    if [ "${#backups[@]}" -gt "$BACKUPS_KEPT" ]; then
        rm -f -- "${backups[@]:0:${#backups[@]}-BACKUPS_KEPT}"
    fi
    log "Backed up to $backup"
fi

log "==> Applying migrations"
compose_at "$target" run --rm api-server python manage.py migrate --noinput

log "==> Restarting containers"
containers_replaced=true
compose_at "$target" up --detach --force-recreate --wait --wait-timeout "$UP_WAIT_SECONDS"

log "==> Checking api-server through reverse-proxy"
api_healthy=false
for _ in $(seq "$HEALTH_CHECK_ATTEMPTS"); do
    # The reverse proxy uses a Cloudflare origin certificate, which only Cloudflare trusts,
    # hence --insecure.
    if curl --fail --silent --insecure --output /dev/null \
        --max-time "$HEALTH_CHECK_TIMEOUT_SECONDS" \
        --resolve api.taigu.tw:443:127.0.0.1 https://api.taigu.tw/api/health/; then
        api_healthy=true
        break
    fi
    sleep "$HEALTH_CHECK_INTERVAL_SECONDS"
done
$api_healthy || fail_and_roll_back "/api/health/ did not return 200 through reverse-proxy."

log "==> Checking that scheduler keeps running"
sleep "$SCHEDULER_SETTLE_SECONDS"
scheduler_container="$(set -e; compose_at "$target" ps -aq scheduler)"
[ -n "$scheduler_container" ] || fail_and_roll_back "The scheduler container does not exist."
state_format='{{.State.Running}} {{.RestartCount}}'
scheduler_state="$(docker inspect --format "$state_format" "$scheduler_container")"
read -r scheduler_running scheduler_restarts <<<"$scheduler_state"
[ "$scheduler_running" = "true" ] || fail_and_roll_back "scheduler stopped."
[ "$scheduler_restarts" = "0" ] ||
    fail_and_roll_back "Docker restarted scheduler $scheduler_restarts times."

trap - ERR
log "✔ Deployed $target"

# Prune only after the deploy succeeds, because a rollback needs the images of the previous
# commit. See docs/plans/archive/0025-backend-auto-deploy.md.
if pruned="$(docker image prune --all --force)"; then
    log "${pruned##*$'\n'}"
else
    log "Warning: removing unused images failed; the deploy still succeeded."
fi
