#!/usr/bin/env bash

# Serves a production build of the frontend at https://local.taigu.tw the way Cloudflare Pages does.
# The dev server registers no service worker, so only this shows how a browser moves from one
# version to the next. Run it again to deploy another version.

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars
check_env dev

fail() {
    print_in_color "$RED" " ✗ $1" >&2
    exit 1
}

label=""
api_version=""
ref=""
for argument in "$@"; do
    case "$argument" in
        --label=*) label="${argument#*=}" ;;
        --api-version=*) api_version="${argument#*=}" ;;
        --ref=*) ref="${argument#*=}" ;;
        *) fail "Unknown argument: $argument" ;;
    esac
done
if ! [[ "$label" =~ ^[A-Za-z0-9]+$ ]]; then
    fail "Set LABEL to letters and digits that no version you deployed before has, such as LABEL=A."
fi
if [ -n "$api_version" ] && ! [[ "$api_version" =~ ^[0-9]+$ ]]; then
    fail "API_VERSION must be an integer."
fi
if [ -n "$ref" ] && ! git rev-parse --verify --quiet "$ref^{commit}" > /dev/null; then
    fail "REF must be a commit."
fi

compose=(docker compose -f compose.dev.yaml)
reverse_proxy="$("${compose[@]}" ps --status running --quiet reverse-proxy)"
if [ -z "$reverse_proxy" ]; then
    fail "The development server is not running. Run \`make start\` first."
fi

# `make start` starts it again, even while the preview runs.
"${compose[@]}" --progress quiet stop frontend
preview="$("${compose[@]}" ps --status running --quiet frontend-preview)"
if [ -z "$preview" ]; then
    "${compose[@]}" --progress quiet up -d frontend-preview
    # nginx looks up the address of `frontend` only when it starts.
    "${compose[@]}" --progress quiet restart reverse-proxy
fi

in_preview=("${compose[@]}" exec -T frontend-preview)
source_directory="$("${in_preview[@]}" mktemp -d)"
if [ -n "$ref" ]; then
    git archive "$ref:frontend" | "${in_preview[@]}" tar -x -C "$source_directory"
else
    "${in_preview[@]}" cp -r /app/. "$source_directory"
fi

"${in_preview[@]}" sh -s -- "$source_directory" "$label" "$api_version" <<'SCRIPT'
set -eu
source_directory="$1"
label="$2"
api_version="$3"
cd "$source_directory"

sed -i "s|<body>|<body><div style=\"position:fixed;z-index:9999;top:0;left:50%;padding:0 8px;background:gold;pointer-events:none\">$label</div>|" index.html
grep -q ">$label</div>" index.html

# Every version then has a JS file that the one before it does not.
echo "Object.assign(globalThis, { previewLabel: \"$label\" });" >> src/pages/Admin/Admin.tsx

if [ -n "$api_version" ]; then
    sed -i "s/^const API_VERSION = .*/const API_VERSION = $api_version;/" src/utils/api.ts
    grep -q "^const API_VERSION = $api_version;" src/utils/api.ts
fi

npx vite build --logLevel error > /dev/null
node scripts/prerender.mjs > /dev/null
find /preview/deployed -mindepth 1 -delete
cp -r build/. /preview/deployed
SCRIPT

is_ready=false
for _ in $(seq 1 60); do
    # Wrangler may never answer a request that it gets while it starts.
    html="$("${compose[@]}" exec -T reverse-proxy wget -T 3 -qO- http://frontend:3000/ 2> /dev/null || true)"
    if [[ "$html" == *">$label</div>"* ]]; then
        is_ready=true
        break
    fi
    sleep 1
done
if [ "$is_ready" = false ]; then
    "${compose[@]}" logs --no-log-prefix --tail 20 frontend-preview >&2
    fail "Wrangler did not serve version $label in time."
fi

print_in_color "$GREEN" " ✔ Version $label deployed to https://local.taigu.tw"
printf "Run \`make stop-preview-frontend\` to return to the dev server\n"
