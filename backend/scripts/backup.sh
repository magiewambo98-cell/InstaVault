#!/usr/bin/env bash
#
# Makes one dated archive of everything that cannot be re-created:
# the data folder (accounts, workspaces, images) and .env (secrets).
#
#   bash scripts/backup.sh
#
# Download the archive it names (SFTP) and keep it somewhere private.
# To run it automatically, add it under Advanced > Scheduled tasks in
# the alwaysdata panel. Only the newest 3 archives are kept.

set -euo pipefail

cd "$(dirname "$0")/.."
DATA_DIR="$(node -e "require('dotenv').config({quiet:true});console.log(require('./src/config').loadConfig().dataDirectory)")"
BACKUP_DIR="${INSTAVAULT_BACKUP_DIR:-$HOME/instavault-backups}"
FILE="$BACKUP_DIR/instavault-$(date -u +%Y%m%d-%H%M%S).tar.gz"

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

# The image cache can be large; pass --no-cache to leave it out.
EXCLUDE=()
[ "${1:-}" = "--no-cache" ] && EXCLUDE=(--exclude="cache")

tar -czf "$FILE" "${EXCLUDE[@]}" \
  -C "$(dirname "$DATA_DIR")" "$(basename "$DATA_DIR")" \
  -C "$(pwd)" .env
chmod 600 "$FILE"

ls -1t "$BACKUP_DIR"/instavault-*.tar.gz | tail -n +4 | xargs -r rm --

echo "Backup written: $FILE ($(du -h "$FILE" | cut -f1))"
