#!/usr/bin/env bash
# Runs ShellCheck over every shell script. Run it from the repository root, as `make test` and CI
# do.

set -euo pipefail

listing="$(git ls-files -- '*.sh' scripts/dev/git-hooks)"
files=()
while IFS= read -r file; do
    files+=("$file")
done <<< "$listing"
docker compose -f compose.dev.yaml --progress quiet run --rm --no-deps shellcheck "${files[@]}"
