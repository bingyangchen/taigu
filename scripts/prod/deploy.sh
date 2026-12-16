#!/usr/bin/env bash
#
# Deploys a commit on origin/main to the production backend, or returns the backend to the
# previously deployed commit when the deploy fails. "後端的自動部署" in
# docs/specs/architecture.md describes the flow.
#
# Usage: deploy.sh [--skip-older] <full SHA of a commit on origin/main>
#
# Run it from the repo on the EC2 instance, as the account that owns the repo, from the copy
# of origin/main's version that the SSM document in aws/ and the manual command in README
# write outside the working tree, never from the working tree: architecture.md says why. For
# the same reason it sources nothing from the repo.
#
# --skip-older: skip the deploy when the commit was merged into main before the deployed one.
# Only the SSM document passes it.
#
# The repo is public and GitHub Actions prints this script's output in the workflow log, so
# never print a value from .env or any other credential, and never turn on `set -x`. Keep the
# output short too: SSM returns only the first 24,000 characters of it.
# (docs/plans/archive/0025-backend-auto-deploy.md)

set -euo pipefail

# Interleave the commands' errors with the rest of the output, which SSM returns as one stream.
exec 2>&1

readonly COMPOSE_FILE="compose.prod.yaml"
# Each step that can hang has a limit, so a run, rollback included, takes at most the sum of
# the limits and waits below, with KILL_AFTER_SECONDS more for each limited step: keep the
# SSM document's timeoutSeconds above that sum
# ("後端的自動部署" in docs/specs/architecture.md).
readonly LOCK_WAIT_SECONDS=900
readonly KILL_AFTER_SECONDS=10
readonly DOCKER_COMMAND_TIMEOUT_SECONDS=60
readonly PULL_TIMEOUT_SECONDS=900
readonly MIGRATION_PLAN_TIMEOUT_SECONDS=300
readonly BACKUP_TIMEOUT_SECONDS=900
readonly MIGRATE_TIMEOUT_SECONDS=1200
readonly UP_WAIT_SECONDS=300
readonly UP_TIMEOUT_SECONDS=$((UP_WAIT_SECONDS + DOCKER_COMMAND_TIMEOUT_SECONDS))
readonly PRUNE_TIMEOUT_SECONDS=300
# compose.prod.yaml gives scheduler no healthcheck: an error that stops main.py at startup,
# such as a failed import, stops or restarts the container within this time.
readonly SCHEDULER_SETTLE_SECONDS=30
readonly HEALTH_CHECK_ATTEMPTS=10
readonly HEALTH_CHECK_TIMEOUT_SECONDS=5
readonly HEALTH_CHECK_INTERVAL_SECONDS=3
readonly BACKUP_DIR="$HOME/deploy-backups"
readonly BACKUPS_KEPT=3

log() {
    printf '%s\n' "$*"
}

exit_with_usage() {
    log "Usage: deploy.sh [--skip-older] <full SHA of a commit on origin/main>"
    exit 2
}

# For failures before the deploy changes anything.
fail() {
    log "✗ Deploy failed: $*"
    exit 1
}

is_full_sha() {
    [[ "$1" =~ ^[0-9a-f]{40}$ ]]
}

get_env_value() {
    sed -n "s/^$1=//p" .env | tail -n 1
}

# Runs a command for at most the given seconds. Reports a timeout on stderr, which a command
# substitution around the call does not capture.
run_for_at_most() {
    local seconds="$1"
    shift
    local status=0
    timeout --kill-after="$KILL_AFTER_SECONDS" "$seconds" "$@" || status=$?
    if [ "$status" -eq 124 ]; then
        log "✗ Stopped after $seconds seconds: $*" >&2
    fi
    return "$status"
}

# Runs docker compose, for at most the given seconds, with the images of the given commit.
# Always name the commit, and run no make target or script of the repo: on a commit from
# before this script, those take the image tag from `git rev-parse main`.
# (docs/plans/archive/0025-backend-auto-deploy.md)
#
# When the time runs out, `docker compose run` passes the SIGTERM to the process in its
# container and removes the container, so a migration stops and Postgres rolls back its
# transaction (seen with Docker Compose v5.5.0).
#
# `timeout` runs the command outside the terminal's foreground process group, where `docker
# compose run` waits on the terminal until the time runs out when a developer deploys from an
# SSH session. So give compose no terminal: stdin from /dev/null here, and `run -T`.
# (seen with GNU coreutils timeout and Docker Compose v5.5.0)
compose_at() {
    local commit="$1"
    local seconds="$2"
    shift 2
    IMAGE_TAG="$commit" run_for_at_most "$seconds" docker compose -f "$COMPOSE_FILE" "$@" \
        </dev/null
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
is_full_sha "$target" || exit_with_usage

cd "$(git rev-parse --show-toplevel)"
[ -f .env ] || fail "$(pwd)/.env does not exist"
[ "$(get_env_value ENV)" = "prod" ] || fail "ENV in .env is not prod"

# The deploy that the SSM document runs and the one a developer runs by hand share this lock.
exec 9>"$(git rev-parse --git-path deploy.lock)"
if ! flock --nonblock 9; then
    log "Waiting for the deploy that is running to finish..."
    flock --wait "$LOCK_WAIT_SECONDS" 9 || fail "another deploy is still running"
fi

[ -z "$(git status --porcelain --untracked-files=no)" ] ||
    fail "the working tree has uncommitted changes"

if ! git cat-file -e "$target^{commit}" 2>/dev/null ||
    ! git merge-base --is-ancestor "$target" origin/main; then
    fail "$target is not on origin/main"
fi

previous=""
deployed_containers="$(compose_at "$target" "$DOCKER_COMMAND_TIMEOUT_SECONDS" ps -aq api-server)"
deployed_container="$(head -n 1 <<<"$deployed_containers")"
if [ -n "$deployed_container" ]; then
    # Not `docker compose ps --format '{{.Image}}'`, which shows an image ID when the image
    # reference has moved to another image (seen with Docker Compose v5.5.0).
    deployed_image="$(
        run_for_at_most "$DOCKER_COMMAND_TIMEOUT_SECONDS" \
            docker inspect --format '{{.Config.Image}}' "$deployed_container"
    )"
    previous="${deployed_image##*:}"
    if ! is_full_sha "$previous"; then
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

printf '%s' "$(get_env_value DOCKER_ACCESS_TOKEN)" |
    run_for_at_most "$DOCKER_COMMAND_TIMEOUT_SECONDS" \
        docker login --username "$(get_env_value DOCKER_USERNAME)" --password-stdin >/dev/null ||
    fail "could not log in to Docker Hub"

containers_replaced=false

# Returns the repo, and the containers if this deploy replaced them, to the deployed commit.
# Migrations stay applied: architecture.md requires them to keep the previous commit working.
roll_back() {
    trap - ERR
    set +e
    # set -E passes the ERR trap into command substitutions and pipelines too: leave the
    # rollback to the main shell, which fails right after the subshell does.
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
    if $containers_replaced && ! compose_at "$previous" "$UP_TIMEOUT_SECONDS" \
        up --detach --force-recreate --wait --wait-timeout "$UP_WAIT_SECONDS"; then
        log "✗ Could not start the containers of $previous."
        exit 1
    fi
    log "Returned to $previous."
    exit 1
}

# For the checks that fail without a failing command.
abort() {
    log "✗ $*"
    roll_back
}

trap roll_back ERR
set -E

log "==> Switching the repo to $target"
git checkout --quiet --detach "$target"

log "==> Pulling images"
compose_at "$target" "$PULL_TIMEOUT_SECONDS" pull --quiet

show_migrations=(run --rm -T api-server python manage.py showmigrations --plan)
migration_plan="$(compose_at "$target" "$MIGRATION_PLAN_TIMEOUT_SECONDS" "${show_migrations[@]}")"
if grep -q '^\[ \]' <<<"$migration_plan"; then
    log "==> Backing up the database"
    mkdir -p "$BACKUP_DIR"
    # Names the commit whose schema the backup holds, which is the one to deploy after
    # restoring it.
    backup="$BACKUP_DIR/$(date +%Y%m%d-%H%M%S)-${previous:-unknown}-to-$target.dump"
    compose_at "$target" "$BACKUP_TIMEOUT_SECONDS" exec -T db \
        sh -c 'pg_dump --username="$POSTGRES_USER" --dbname="$POSTGRES_DB" --format=custom' \
        >"$backup.partial"
    mv "$backup.partial" "$backup"
    # Each name starts with its time, so the glob sorts them from the oldest.
    backups=("$BACKUP_DIR"/*.dump)
    if [ "${#backups[@]}" -gt "$BACKUPS_KEPT" ]; then
        rm -f -- "${backups[@]:0:${#backups[@]}-BACKUPS_KEPT}"
    fi
    log "Backed up to $backup"
fi

log "==> Applying migrations"
compose_at "$target" "$MIGRATE_TIMEOUT_SECONDS" \
    run --rm -T api-server python manage.py migrate --noinput

log "==> Restarting containers"
containers_replaced=true
compose_at "$target" "$UP_TIMEOUT_SECONDS" \
    up --detach --force-recreate --wait --wait-timeout "$UP_WAIT_SECONDS"

log "==> Checking api-server through reverse-proxy"
api_healthy=false
for _ in $(seq "$HEALTH_CHECK_ATTEMPTS"); do
    # --insecure: the reverse proxy serves a Cloudflare origin certificate, which only
    # Cloudflare trusts.
    if curl --fail --silent --insecure --output /dev/null \
        --max-time "$HEALTH_CHECK_TIMEOUT_SECONDS" \
        --resolve api.taigu.tw:443:127.0.0.1 https://api.taigu.tw/api/health/; then
        api_healthy=true
        break
    fi
    sleep "$HEALTH_CHECK_INTERVAL_SECONDS"
done
$api_healthy || abort "/api/health/ did not return 200 through reverse-proxy."

log "==> Checking that scheduler keeps running"
sleep "$SCHEDULER_SETTLE_SECONDS"
scheduler_container="$(compose_at "$target" "$DOCKER_COMMAND_TIMEOUT_SECONDS" ps -aq scheduler)"
[ -n "$scheduler_container" ] || abort "The scheduler container does not exist."
state_format='{{.State.Running}} {{.RestartCount}}'
scheduler_state="$(
    run_for_at_most "$DOCKER_COMMAND_TIMEOUT_SECONDS" \
        docker inspect --format "$state_format" "$scheduler_container"
)"
read -r scheduler_running scheduler_restarts <<<"$scheduler_state"
[ "$scheduler_running" = "true" ] || abort "scheduler stopped."
[ "$scheduler_restarts" = "0" ] || abort "Docker restarted scheduler $scheduler_restarts times."

trap - ERR
log "✔ Deployed $target"

# Only now: a rollback needs the images of the previously deployed commit.
# (docs/plans/archive/0025-backend-auto-deploy.md)
if pruned="$(run_for_at_most "$PRUNE_TIMEOUT_SECONDS" docker image prune --all --force)"; then
    log "$(tail -n 1 <<<"$pruned")"
else
    log "Warning: removing unused images failed; the deploy still succeeded."
fi
