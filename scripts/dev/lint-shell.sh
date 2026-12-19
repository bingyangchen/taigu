#!/usr/bin/env bash
# Runs ShellCheck over every shell script. Run it from the repository root, as `make test` and CI
# do.

set -euo pipefail
source ./scripts/common.sh

listing="$(set -e; print_files "${SHELL_SCRIPT_PATHSPECS[@]}")"
files=()
while IFS= read -r file; do
    files+=("$file")
done <<< "$listing"
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps shellcheck "${files[@]}"
