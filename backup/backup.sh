#!/bin/sh
# One backup: the database and the blog images, then backups older than
# BACKUP_KEEP_DAYS are removed. Run every day by the db-backup service
# (docker-compose-prod.yml); see the README, "Sauvegardes".
set -eu

# The dumps hold e-mail addresses and password hashes: readable by root only.
umask 077

BACKUP_DIR=/backups
MEDIA_DIR=/blog_media
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
stamp=$(date -u +%Y%m%d-%H%M%S)

db_file="$BACKUP_DIR/db-$stamp.dump"
media_file="$BACKUP_DIR/media-$stamp.tar.gz"

# Removes the backups of one kind older than KEEP_DAYS. Called only once a new
# backup of that kind is safe: if backups keep failing, the old ones stay, and
# a kind that keeps failing never stops the other from being cleaned up.
prune() {
  find "$BACKUP_DIR" -maxdepth 1 -name "$1" -mtime +"$KEEP_DAYS" -delete
}

# Each file is written under a temporary name and renamed once complete, so a
# failed run never leaves a file that looks like a good backup. The temporary
# files go when the script exits, and those of a killed run an hour later.
trap 'rm -f "$db_file.part" "$media_file.part"' EXIT
find "$BACKUP_DIR" -maxdepth 1 -name '*.part' -mmin +60 -delete

pg_dump --format=custom --file="$db_file.part"
pg_restore --list "$db_file.part" > /dev/null # fails if the dump is unreadable
mv "$db_file.part" "$db_file"
prune 'db-*.dump'

tar -czf "$media_file.part" -C "$MEDIA_DIR" .
mv "$media_file.part" "$media_file"
prune 'media-*.tar.gz'

echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) backup ok: $(basename "$db_file")" \
  "($(du -h "$db_file" | cut -f1)), $(basename "$media_file")" \
  "($(du -h "$media_file" | cut -f1))"

# Tells Healthchecks.io that this backup worked: an email goes out when the
# signal stops coming. Tried three times, since the next chance is a day away. The
# backup is done, so a failure here is only logged, without the address: whoever
# knows it can send false signals.
heartbeat() {
  for pause in 5 5 0; do
    wget -q -T 10 -O /dev/null "$HEALTHCHECK_BACKUP_URL" 2> /dev/null && return
    sleep "$pause"
  done
  return 1
}
if [ -n "${HEALTHCHECK_BACKUP_URL:-}" ]; then
  heartbeat || echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) heartbeat FAILED" >&2
fi
