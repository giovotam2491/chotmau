#!/bin/sh
# Run against a local PostgreSQL trial cluster; creates two new databases.
set -eu
umask 077
if [ "$#" -ne 1 ] || [ ! -f "$1/chotmau.sqlite" ] || [ ! -d "$1/uploads" ]; then
  echo "Usage: rehearse.sh SNAPSHOT_DIRECTORY" >&2
  exit 2
fi
: "${PGHOST:?Set PGHOST to the trial cluster socket directory}"
case "$PGHOST" in /*) ;; *) echo "Expected a local Unix socket directory" >&2; exit 2 ;; esac
scripts=$(dirname "$0")
trial_dir=$(mktemp -d "${TMPDIR:?}/chotmau-pg.XXXXXXXX")
suffix=$(basename "$trial_dir" | tr -cd '[:alnum:]' | tr '[:upper:]' '[:lower:]')
trial_db="cm_import_$suffix"
restore_db="cm_restore_$suffix"
trap 'rm -rf -- "$trial_dir"' EXIT
export PYTHONDONTWRITEBYTECODE=1

# Finish producing the transaction before opening the destination database.
python3 "$scripts/import_snapshot.py" "$1/chotmau.sqlite" > "$trial_dir/import.sql"
createdb "$trial_db"
PGDATABASE="$trial_db" psql -X -w -q -v ON_ERROR_STOP=1 -f "$trial_dir/import.sql" > /dev/null
cp -R "$1/uploads" "$trial_dir/uploads"
PGDATABASE="$trial_db" python3 "$scripts/verify_snapshot.py" "$1/chotmau.sqlite" "$trial_dir/uploads"

pg_dump -Fc -f "$trial_dir/db.dump" "$trial_db"
createdb "$restore_db"
pg_restore --exit-on-error --single-transaction -d "$restore_db" "$trial_dir/db.dump"
PGDATABASE="$restore_db" python3 "$scripts/verify_snapshot.py" "$1/chotmau.sqlite" "$trial_dir/uploads"
printf 'Import database: %s\nRestored database: %s\n' "$trial_db" "$restore_db"
