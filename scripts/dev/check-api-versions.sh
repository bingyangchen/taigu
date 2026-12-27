#!/usr/bin/env bash

# A frontend whose API version is below the minimum has all its requests rejected. See
# 「比對前端與後端的 API 版本號」 in docs/specs/architecture/deployment.md.

set -euo pipefail
source ./scripts/common.sh

FRONTEND_FILE=frontend/src/utils/api.ts
BACKEND_FILE=api-server/main/settings.py

# Prints the number captured by the pattern, which must match exactly one line of the file.
print_version() {
    local file="$1"
    local pattern="$2"
    local version
    version="$(sed -nE "s/$pattern/\1/p" "$file")"
    if ! [[ "$version" =~ ^[0-9]+$ ]]; then
        print_in_color "$RED" " ✗ $file must have exactly one line that matches '$pattern'." >&2
        exit 1
    fi
    echo "$version"
}

frontend_version="$(set -e; print_version "$FRONTEND_FILE" '^const API_VERSION = ([0-9]+);$')"
minimum_version="$(set -e; print_version "$BACKEND_FILE" '^MIN_API_VERSION = ([0-9]+)$')"
if [ "$frontend_version" -lt "$minimum_version" ]; then
    print_in_color "$RED" " ✗ The backend would reject every user: API_VERSION in $FRONTEND_FILE is $frontend_version, below MIN_API_VERSION in $BACKEND_FILE, which is $minimum_version." >&2
    exit 1
fi
echo "The frontend's API version is $frontend_version, and the backend accepts $minimum_version and above."
