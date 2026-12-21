#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

# No require_triggered_by_make: the post-merge hook also runs this script, outside make.

load_env_vars
check_env dev
echo "Installing git hooks..."

find .git/hooks -type f ! -name '*.sample' -delete
cp -R scripts/dev/git-hooks/* .git/hooks/
chmod +x .git/hooks/*

clear_previous_line
print_in_color "$GREEN" "Installing git hooks... ✔"
