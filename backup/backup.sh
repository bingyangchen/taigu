#!/usr/bin/env bash
#
# Backs up the database that the PG* variables name to the rclone remote `backups`. See
# docs/specs/architecture/backup.md.
#
# The deploy runs this script and its log is public, so never print the B2 key, and never use
# `set -x` or rclone's `-vv`. The deploy also relies on the exit code: it must not be 0 unless
# the backup was uploaded, or the migrations would run without one.

set -euo pipefail

readonly UPLOAD_BYTES_PER_SECOND="1M"
readonly KILL_AFTER_SECONDS=10

make_backup() {
    # Only encrypted data may reach the disk, so pg_dump writes straight to age.
    pg_dump --format=custom --compress=zstd |
        age --encrypt --recipient "$BACKUP_AGE_PUBLIC_KEY" > "$encrypted_dump"
    # Not piped from age: if pg_dump failed halfway, an incomplete backup would be left on B2,
    # where the key on EC2 cannot delete it and backup-monitor takes it for a new backup.
    rclone copyto --bwlimit "$UPLOAD_BYTES_PER_SECOND" \
        "$encrypted_dump" "backups:$BACKUP_BUCKET/$backup_name"
}

encrypted_dump="$(mktemp)"
trap 'rm -f "$encrypted_dump"' EXIT
backup_name="taigu-$(date +%Y-%m-%d-%H%M%S).age"

export UPLOAD_BYTES_PER_SECOND encrypted_dump backup_name
export -f make_backup
status=0
timeout --kill-after="$KILL_AFTER_SECONDS" "$BACKUP_TIME_LIMIT_SECONDS" \
    bash -euo pipefail -c make_backup || status=$?
if [ "$status" -ne 0 ]; then
    # 124 is how `timeout` reports that the time limit was reached.
    echo "✗ Backup failed with exit code $status." >&2
    exit 1
fi
echo "✔ Backed up to $backup_name"
