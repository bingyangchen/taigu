#!/usr/bin/env bash

set -euo pipefail
source "$(dirname "$(realpath "$0")")/../common.sh"

# No require_triggered_by_make: the post-merge hook also runs this script, outside make.

load_env_vars
check_env dev
echo "Installing git hooks..."

find .git/hooks -type f ! -name '*.sample' -delete
SCRIPT_DIR=$(dirname "$(realpath "$0")")
cp -R "$SCRIPT_DIR"/git-hooks/* .git/hooks/
chmod +x .git/hooks/*

clear_previous_line
printf "${GREEN}Installing git hooks... ✔${RESET}\n"
