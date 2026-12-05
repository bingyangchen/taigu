#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env dev

if [ -z "${NGROK_AUTHTOKEN:-}" ]; then
    printf "${RED} ✗ NGROK_AUTHTOKEN is not set in .env. Copy it from https://dashboard.ngrok.com/get-started/your-authtoken.${RESET}\n" >&2
    exit 1
fi

# api-server adds this value to ALLOWED_HOSTS as it is, so it must be the bare domain.
if [[ ! "${NGROK_URL:-}" =~ ^[a-z0-9.-]+$ ]]; then
    printf "${RED} ✗ Set NGROK_URL in .env to the domain on the Domains page of https://dashboard.ngrok.com, without https://.${RESET}\n" >&2
    exit 1
fi
if [ -z "$(docker compose -f compose.dev.yaml ps --status running --quiet reverse-proxy)" ]; then
    printf "${RED} ✗ The development server is not running. Run \`make start\` first.${RESET}\n" >&2
    exit 1
fi
if [ "$(docker compose -f compose.dev.yaml exec -T api-server printenv NGROK_URL || true)" != "$NGROK_URL" ]; then
    printf "${RED} ✗ api-server was started with a different NGROK_URL. Run \`make restart\` first.${RESET}\n" >&2
    exit 1
fi

docker compose -f compose.dev.yaml --progress quiet up -d ngrok

# ngrok takes a few seconds to open the tunnel, and its local API is the only place
# that reports the URL it got.
url=""
for _ in $(seq 1 20); do
    if [ -z "$(docker compose -f compose.dev.yaml ps --status running --quiet ngrok)" ]; then
        docker compose -f compose.dev.yaml logs --no-log-prefix --tail 20 ngrok >&2
        printf "${RED} ✗ ngrok stopped before opening the tunnel.${RESET}\n" >&2
        exit 1
    fi
    url=$(docker compose -f compose.dev.yaml exec -T ngrok wget -qO- http://127.0.0.1:4040/api/tunnels 2> /dev/null \
        | grep -o '"public_url":"[^"]*"' | head -n 1 | cut -d '"' -f 4 || true)
    if [ -n "$url" ]; then
        break
    fi
    sleep 1
done
if [ -z "$url" ]; then
    # Stop ngrok, so it cannot open the tunnel later while the developer thinks it failed.
    docker compose -f compose.dev.yaml logs --no-log-prefix --tail 20 ngrok >&2
    docker compose -f compose.dev.yaml --progress quiet rm --stop --force ngrok
    printf "${RED} ✗ ngrok did not open the tunnel in time, so it was stopped.${RESET}\n" >&2
    exit 1
fi

printf "${GREEN} ✔ Tunnel open at ${url}${RESET}\n"
printf "Run \`make stop-tunnel\` to close it; \`docker compose -f compose.dev.yaml logs -f ngrok\` shows its log.\n"
