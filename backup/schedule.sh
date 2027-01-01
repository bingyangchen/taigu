#!/usr/bin/env bash
#
# Runs backup.sh at each of BACKUP_TIMES. backup-monitor notifies the developer when the
# backups stop, so a failed backup is only logged here.

set -euo pipefail

# In the time zone that TZ sets. "備份的頻率" in docs/specs/architecture/backup.md says why
# these times, and MAX_BACKUP_AGE_HOURS in backup-monitor/src/index.ts depends on the interval.
readonly BACKUP_TIMES=(02:30 08:30 14:30 20:30)

# Prints the first backup time after the given one. Both are in seconds since the epoch.
get_next_backup_time() {
    local now="$1"
    local today
    local time
    local next
    today="$(date --date="@$now" +%F)"
    for time in "${BACKUP_TIMES[@]}"; do
        next="$(date --date="$today $time" +%s)"
        if [ "$next" -gt "$now" ]; then
            echo "$next"
            return
        fi
    done
    date --date="$today ${BACKUP_TIMES[0]} 1 day" +%s
}

main() {
    local now
    local next
    local next_text
    # Stops a container with an unfinished .env.backup when it starts, not at its first backup.
    : "${RCLONE_CONFIG_BACKUPS_ACCOUNT:?}" "${RCLONE_CONFIG_BACKUPS_KEY:?}"
    : "${BACKUP_BUCKET:?}" "${BACKUP_AGE_PUBLIC_KEY:?}"
    while true; do
        now="$(date +%s)"
        next="$(set -e; get_next_backup_time "$now")"
        next_text="$(date --date="@$next" '+%F %T')"
        echo "Next backup: $next_text"
        sleep "$((next - now))"
        bash "$(dirname "$0")/backup.sh" || true
    done
}

# The tests source this file for get_next_backup_time.
if [ "${BASH_SOURCE[0]}" = "$0" ]; then
    main
fi
