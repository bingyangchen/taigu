#!/usr/bin/env bash

set -euo pipefail
source ./scripts/common.sh

require_triggered_by_make
load_env_vars
check_env dev

HOSTS_LINE="127.0.0.1 local.taigu.tw"
HOSTS_FILE="/etc/hosts"

if grep -q "local.taigu.tw" "$HOSTS_FILE"; then
    print_in_color "$GREEN" " ✓ 'local.taigu.tw' is already configured in $HOSTS_FILE."
else
    print_in_color "$YELLOW" "Adding 'local.taigu.tw' to $HOSTS_FILE... (requires sudo)"
    sudo sh -c "echo '' >> $HOSTS_FILE"
    sudo sh -c "echo '# Taigu Development' >> $HOSTS_FILE"
    sudo sh -c "echo '$HOSTS_LINE' >> $HOSTS_FILE"

    if [[ "$OSTYPE" == "darwin"* ]]; then
        print_in_color "$BLUE" "Flushing DNS cache..."
        sudo dscacheutil -flushcache
        sudo killall -HUP mDNSResponder || true
    fi
    print_in_color "$GREEN" " ✓ Successfully added 'local.taigu.tw' to $HOSTS_FILE."
fi
