#!/usr/bin/env bash
#
# Installs or updates the InstaVault backend on alwaysdata (or any
# server you reach over SSH). Safe to run again after every `git pull`.
#
#   cd ~/InstaVault/backend
#   bash scripts/deploy-alwaysdata.sh
#
# What it does:
#   1. installs the production dependencies
#   2. creates the data folder OUTSIDE the code folder, so updating or
#      re-cloning the code can never delete accounts, posts or images
#   3. on the first run only, writes .env with freshly generated secrets
#      and asks for the administrator's email and password
#
# It never overwrites an existing .env and never touches existing data.

set -euo pipefail

cd "$(dirname "$0")/.."
BACKEND_DIR="$(pwd)"
DATA_DIR="${INSTAVAULT_DATA_DIR:-$HOME/instavault-data}"
ACCOUNT="${USER:-your-account}"

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "Node.js $NODE_MAJOR is too old. In the alwaysdata panel open"
  echo "Environment > Node.js, choose version 22, then run this again."
  exit 1
fi

echo "==> Installing dependencies"
npm ci --omit=dev --no-audit --no-fund

echo "==> Data folder: $DATA_DIR"
mkdir -p "$DATA_DIR"
chmod 700 "$DATA_DIR"

if [ -f .env ]; then
  echo "==> .env already exists - left unchanged"
else
  echo "==> First run: creating .env"

  ADMIN_EMAIL="${ADMIN_EMAIL:-}"
  ADMIN_PASSWORD="${ADMIN_PASSWORD:-}"
  ADMIN_NAME="${ADMIN_NAME:-}"
  API_URL="${PUBLIC_BASE_URL:-}"

  [ -n "$ADMIN_EMAIL" ] || read -r -p "Administrator email: " ADMIN_EMAIL
  while [ "${#ADMIN_PASSWORD}" -lt 8 ]; do
    read -r -s -p "Administrator password (8+ characters, hidden): " ADMIN_PASSWORD
    echo
  done
  [ -n "$ADMIN_NAME" ] || read -r -p "Administrator name: " ADMIN_NAME
  if [ -z "$API_URL" ]; then
    read -r -p "Public address of this API [https://$ACCOUNT.alwaysdata.net]: " API_URL
    API_URL="${API_URL:-https://$ACCOUNT.alwaysdata.net}"
  fi

  secret() { node -e "console.log(require('crypto').randomBytes($1).toString('hex'))"; }

  umask 077
  cat > .env <<ENV
NODE_ENV=production

# Secrets - generated on $(date -u +%Y-%m-%d). Keep a private copy:
# without TOKEN_ENCRYPTION_KEY saved Apify/Instagram tokens are unreadable.
JWT_SECRET=$(secret 48)
TOKEN_ENCRYPTION_KEY=$(secret 32)

# Accounts, workspaces and images. Outside the code folder on purpose.
DATA_DIR=$DATA_DIR

# The administrator. The password is only used to create the account.
ADMIN_EMAIL=$ADMIN_EMAIL
ADMIN_PASSWORD=$ADMIN_PASSWORD
ADMIN_NAME=$ADMIN_NAME
REGISTRATION_MODE=approval

# Your Vercel address, e.g. https://instavault.vercel.app (no trailing slash).
# Fill this in after the frontend is deployed, then restart the site.
FRONTEND_URL=${FRONTEND_URL:-}

# Public address of this API (used for Instagram publishing).
PUBLIC_BASE_URL=${API_URL%/}

# Cap on cached Instagram images, in MB. Lower it if disk space is tight.
IMAGE_CACHE_MAX_MB=${IMAGE_CACHE_MAX_MB:-300}
ENV
  echo "    Wrote $BACKEND_DIR/.env"
fi

# Fail now, with a readable message, rather than when the site starts.
node -e "
  require('dotenv').config({ quiet: true });
  const c = require('./src/config').loadConfig();
  if (!c.adminEmail) console.log('    Note: ADMIN_EMAIL is empty - run: npm run create-admin');
  if (c.allowedOrigins.length <= 2) console.log('    Note: FRONTEND_URL is empty - set it once Vercel gives you an address.');
"

cat <<DONE

==> Ready. In the alwaysdata panel: Web > Sites > (your site) > Modify

    Type:              Node.js
    Command:           node server.js
    Working directory: $BACKEND_DIR

    Save, then press Restart on the Sites page.
    Test:  https://$ACCOUNT.alwaysdata.net/api/health

    Disk in use:  code $(du -sh "$BACKEND_DIR" | cut -f1)  ·  data $(du -sh "$DATA_DIR" | cut -f1)
DONE
