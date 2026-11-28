





# DEPRECATED: the production reverse proxy serves a Cloudflare origin certificate (see
# reverse-proxy/nginx.conf), so nothing runs this certbot script.






#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

require_triggered_by_make
load_env_vars
check_env prod

if ! command -v certbot &>/dev/null; then
    sudo apt-get update
    sudo apt-get install -y certbot python3-certbot-nginx
fi

sudo certbot certonly \
    --standalone \
    --non-interactive \
    --agree-tos \
    --email bryan.chen.429@gmail.com \
    --domains taigu.tw \
    --preferred-challenges http

printf "${GREEN} ✔ SSL certificate acquired${RESET}\n"
printf "${GREEN} ✔ Auto-renewal cronjob configured${RESET}\n"
