#!/bin/sh
# Puts back a backup made by backup.sh, replacing the current data.
# Run by the db-restore service, with the backend stopped; see the README,
# "Sauvegardes":
#   docker compose -f docker-compose-prod.yml run --rm db-restore \
#     db-20261209-030000.dump [media-20261209-030000.tar.gz]
set -eu

if [ $# -lt 1 ] || [ $# -gt 2 ]; then
  echo "usage: restore.sh <db-file.dump> [media-file.tar.gz] (names from the backup folder)" >&2
  exit 2
fi

db_file="/backups/$(basename "$1")"
media_file=""
if [ $# -eq 2 ]; then
  media_file="/backups/$(basename "$2")"
fi

# Check both files before touching anything.
[ -f "$db_file" ] || { echo "not found: $db_file" >&2; exit 1; }
pg_restore --list "$db_file" > /dev/null
if [ -n "$media_file" ]; then
  [ -f "$media_file" ] || { echo "not found: $media_file" >&2; exit 1; }
  tar -tzf "$media_file" > /dev/null
fi

# A running backend holds connections: the restore would wait on its locks,
# and the backend could write between the restore and its restart.
others=$(psql --no-psqlrc --tuples-only --no-align --command \
  "SELECT count(*) FROM pg_stat_activity
   WHERE datname = current_database() AND pid <> pg_backend_pid()")
if [ "$others" -ne 0 ]; then
  echo "$others other connection(s) to $PGDATABASE: stop the backend first" >&2
  echo "  docker compose -f docker-compose-prod.yml stop backend" >&2
  exit 1
fi

# One transaction: if anything fails, the database stays as it was.
pg_restore --clean --if-exists --no-owner --single-transaction \
  --dbname="$PGDATABASE" "$db_file"
echo "database restored from $(basename "$db_file")"

if [ -n "$media_file" ]; then
  find /blog_media -mindepth 1 -delete
  tar -xzf "$media_file" -C /blog_media
  echo "blog images restored from $(basename "$media_file")"
fi
