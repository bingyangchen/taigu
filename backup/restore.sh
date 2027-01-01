#!/usr/bin/env bash
#
# Restores a backup into a new, empty database, with the age private key read from stdin.
# docs/guides/operations.md has the steps, and "還原" in docs/specs/architecture/backup.md has
# the rules for the private key.
#
# Usage: restore.sh <backup name, as `rclone lsf --b2-versions` prints it> <database>

set -euo pipefail

if [ $# -ne 2 ]; then
    echo "Usage: restore.sh <backup name> <database>" >&2
    exit 2
fi
backup_name="$1"
database="$2"
# Never an argument, an environment variable, or a file, which would keep the key in the shell
# history, the container's config, or the disk.
private_key="$(cat)"

# --b2-versions finds the backups that the lifecycle rule has hidden.
if ! rclone cat --b2-versions "backups:$BACKUP_BUCKET/$backup_name" |
    age --decrypt --identity <(printf '%s\n' "$private_key") |
    pg_restore --exit-on-error --no-owner --dbname="$database"; then
    echo "✗ Restore failed. Try again with another new, empty database." >&2
    exit 1
fi
echo "✔ Restored $backup_name into $database"
