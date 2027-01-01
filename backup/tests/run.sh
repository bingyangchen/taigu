#!/usr/bin/env bash
#
# Tests the scripts in backup/ against a temporary PostgreSQL server and a local directory in
# place of B2. Runs in the backup image:
#   bash tests/run.sh

set -euo pipefail
cd "$(dirname "$0")/.."

work="$(mktemp -d)"
trap 'pg_ctl --pgdata="$work/data" --mode=immediate stop >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

fail() {
    echo "✗ $1" >&2
    exit 1
}

expect_equal() {
    [ "$1" = "$2" ] || fail "${FUNCNAME[1]}: expected '$2', got '$1'"
}

# Runs a command that has to fail. `if` turns `set -e` off in functions, so pass only commands.
expect_failure() {
    if "$@" > "$work/output" 2>&1; then
        fail "${FUNCNAME[1]}: expected a failure from: $*"
    fi
}

list_backups() {
    rclone lsf "backups:$BACKUP_BUCKET"
}

start_test() {
    rm -rf "$BACKUP_BUCKET"
    mkdir "$BACKUP_BUCKET"
    dropdb --if-exists --force restored 2> /dev/null
    createdb restored
}

make_one_backup() {
    bash backup.sh > "$work/output"
    backup_name="$(set -e; list_backups)"
}

test_restores_what_was_backed_up() {
    local original
    local restored
    make_one_backup
    bash restore.sh "$backup_name" restored < "$work/private-key" > "$work/output"
    original="$(pg_dump)"
    restored="$(pg_dump --dbname=restored)"
    # pg_dump 16.10 and later write a random key in these two lines.
    original="$(sed '/^\\\(un\)\{0,1\}restrict /d' <<< "$original")"
    restored="$(sed '/^\\\(un\)\{0,1\}restrict /d' <<< "$restored")"
    expect_equal "$restored" "$original"
    grep -q "$SECRET_MEMO" <<< "$restored" || fail "The restored database lacks the memo."
}

test_uploads_only_encrypted_data() {
    local header
    make_one_backup
    header="$(head -n 1 "$BACKUP_BUCKET/$backup_name")"
    expect_equal "$header" "age-encryption.org/v1"
}

test_leaves_nothing_on_the_disk() {
    local leftovers
    make_one_backup
    leftovers="$(find "${TMPDIR:?}" -type f)"
    expect_equal "$leftovers" ""
}

test_uploads_nothing_when_the_dump_fails() {
    local backups
    expect_failure env PGDATABASE=missing bash backup.sh
    backups="$(set -e; list_backups)"
    expect_equal "$backups" ""
}

test_uploads_nothing_when_the_encryption_fails() {
    local backups
    expect_failure env BACKUP_AGE_PUBLIC_KEY=age1wrong bash backup.sh
    backups="$(set -e; list_backups)"
    expect_equal "$backups" ""
}

test_fails_when_the_upload_fails() {
    expect_failure env BACKUP_BUCKET=/proc/missing bash backup.sh
}

test_stops_a_backup_that_hangs() {
    local backups
    local locked
    local processes
    local held_lock="SELECT pid FROM pg_locks WHERE mode = 'AccessExclusiveLock' AND relation = 'memo'::regclass"
    # pg_dump waits for this lock.
    psql --quiet --command="BEGIN; LOCK TABLE memo; SELECT pg_sleep(60)" > /dev/null 2>&1 &
    locked=false
    until [ "$locked" = t ]; do
        sleep 0.1
        locked="$(psql --tuples-only --no-align --command="SELECT EXISTS ($held_lock)")"
    done
    expect_failure env BACKUP_TIME_LIMIT_SECONDS=2 bash backup.sh
    for _ in {1..50}; do
        processes="$(cat /proc/[0-9]*/comm 2> /dev/null || true)"
        grep -qx pg_dump <<< "$processes" || break
        sleep 0.1
    done
    if grep -qx pg_dump <<< "$processes"; then
        fail "pg_dump still runs after the time limit."
    fi
    psql --quiet --command="SELECT pg_terminate_backend(pid) FROM ($held_lock) AS held" > /dev/null
    wait
    backups="$(set -e; list_backups)"
    expect_equal "$backups" ""
}

test_fails_to_restore_with_another_private_key() {
    make_one_backup
    age-keygen > "$work/other-key" 2> /dev/null
    expect_failure bash restore.sh "$backup_name" restored < "$work/other-key"
}

test_fails_to_restore_an_incomplete_backup() {
    make_one_backup
    truncate --size=-1 "$BACKUP_BUCKET/$backup_name"
    expect_failure bash restore.sh "$backup_name" restored < "$work/private-key"
}

test_fails_to_restore_a_missing_backup() {
    expect_failure bash restore.sh missing.age restored < "$work/private-key"
}

test_fails_to_restore_into_a_database_with_data() {
    make_one_backup
    expect_failure bash restore.sh "$backup_name" "$PGDATABASE" < "$work/private-key"
}

test_finds_the_next_backup_time() {
    local case
    local now
    local expected
    local next
    for case in \
        "2027-01-01 02:29:59|2027-01-01 02:30:00" \
        "2027-01-01 02:30:00|2027-01-01 08:30:00" \
        "2027-01-01 08:31:00|2027-01-01 14:30:00" \
        "2027-01-01 20:29:00|2027-01-01 20:30:00" \
        "2027-12-31 20:30:00|2028-01-01 02:30:00"; do
        now="$(date --date="${case%|*}" +%s)"
        expected="${case#*|}"
        # shellcheck source=backup/schedule.sh
        next="$(source ./schedule.sh && get_next_backup_time "$now")"
        next="$(date --date="@$next" '+%F %T')"
        expect_equal "$next" "$expected"
    done
}

test_refuses_to_start_without_its_settings() {
    expect_failure env --unset=BACKUP_AGE_PUBLIC_KEY timeout 5 bash schedule.sh
    grep -q "BACKUP_AGE_PUBLIC_KEY" "$work/output" || fail "The error does not name the variable."
}

readonly SECRET_MEMO="台積電 memo"
export PGHOST="$work" PGUSER=postgres PGDATABASE=taigu TMPDIR="$work/tmp"
export RCLONE_CONFIG_BACKUPS_TYPE=local BACKUP_BUCKET="$work/bucket"
export RCLONE_CONFIG_BACKUPS_ACCOUNT=unused RCLONE_CONFIG_BACKUPS_KEY=unused
mkdir "$TMPDIR"
age-keygen > "$work/private-key" 2> /dev/null
BACKUP_AGE_PUBLIC_KEY="$(age-keygen -y "$work/private-key")"
export BACKUP_AGE_PUBLIC_KEY

initdb --pgdata="$work/data" --username=postgres --encoding=UTF8 --locale=C.UTF-8 \
    --auth=trust > /dev/null
pg_ctl --pgdata="$work/data" --options="-c listen_addresses= -c unix_socket_directories=$work" \
    --log="$work/server.log" --wait start > /dev/null
createdb
# Enough rows for a backup of several 64 KiB chunks, which age decrypts one by one. Then an
# incomplete backup fails only after pg_restore has received data, as a real one would.
psql --quiet --set=ON_ERROR_STOP=1 --set=memo="$SECRET_MEMO" <<'SQL'
CREATE TABLE memo (id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY, body text NOT NULL);
INSERT INTO memo (body) SELECT md5(i::text) FROM generate_series(1, 20000) AS i;
INSERT INTO memo (body) VALUES (:'memo');
CREATE INDEX memo_body_idx ON memo (body);
SQL

tests="$(compgen -A function test_)"
for test in $tests; do
    start_test
    "$test"
    echo "✔ $test"
done
