#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env dev

compose=(docker compose -f compose.dev.yaml)

if [ -z "${TUNNEL_TOKEN:-}" ]; then
    printf "${RED} ✗ TUNNEL_TOKEN is not set in .env. Copy it from the tunnel's install command under Networking > Tunnels on https://dash.cloudflare.com.${RESET}\n" >&2
    exit 1
fi
if [[ ! "${TUNNEL_HOST:-}" =~ ^[a-z0-9.-]+$ ]]; then
    printf "${RED} ✗ Set TUNNEL_HOST in .env to the tunnel's published application hostname, without https://.${RESET}\n" >&2
    exit 1
fi
if [ -z "$("${compose[@]}" ps --status running --quiet reverse-proxy)" ]; then
    printf "${RED} ✗ The development server is not running. Run \`make start\` first.${RESET}\n" >&2
    exit 1
fi
if [ "$("${compose[@]}" exec -T api-server printenv TUNNEL_HOST || true)" != "$TUNNEL_HOST" ]; then
    printf "${RED} ✗ api-server was started with a different TUNNEL_HOST. Run \`make restart\` first.${RESET}\n" >&2
    exit 1
fi

# A new container, so its log holds no configuration from an earlier run.
"${compose[@]}" --progress quiet up -d --force-recreate cloudflared

is_ready=false
for _ in $(seq 1 20); do
    if [ -z "$("${compose[@]}" ps --status running --quiet cloudflared)" ]; then
        "${compose[@]}" logs --no-log-prefix --tail 20 cloudflared >&2
        printf "${RED} ✗ cloudflared stopped before opening the tunnel.${RESET}\n" >&2
        exit 1
    fi

    # The cloudflared image has no shell or HTTP client, so another container reads /ready.
    # /ready only means cloudflared reached Cloudflare, so also wait for the configuration
    # it logs to route TUNNEL_HOST, which the Cloudflare dashboard sets up.
    if "${compose[@]}" exec -T reverse-proxy wget -qO /dev/null http://cloudflared:2000/ready 2> /dev/null; then
        config_log_line=$("${compose[@]}" logs --no-log-prefix cloudflared | grep "Updated to new configuration" | tail -n 1 || true)
        if [[ "$config_log_line" == *"hostname\\\":\\\"${TUNNEL_HOST}\\\""* ]]; then
            is_ready=true
            break
        fi
        if [ -n "$config_log_line" ]; then
            "${compose[@]}" --progress quiet rm --stop --force cloudflared
            printf "${RED} ✗ The tunnel does not route ${TUNNEL_HOST}, so cloudflared was stopped. Add a published application route for it on the Cloudflare dashboard.${RESET}\n" >&2
            exit 1
        fi
    fi
    sleep 1
done
if [ "$is_ready" = false ]; then
    # Stop cloudflared, so it cannot open the tunnel later while the developer thinks it failed.
    "${compose[@]}" logs --no-log-prefix --tail 20 cloudflared >&2
    "${compose[@]}" --progress quiet rm --stop --force cloudflared
    printf "${RED} ✗ The tunnel did not open for ${TUNNEL_HOST} in time, so cloudflared was stopped.${RESET}\n" >&2
    exit 1
fi

printf "${GREEN} ✔ Tunnel open at https://${TUNNEL_HOST}${RESET}\n"
printf "Run \`make stop-tunnel\` to close it\n"
