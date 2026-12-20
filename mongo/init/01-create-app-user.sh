#!/bin/bash
# Creates a least-privilege application user for the API connector catalog.
# Runs only on first volume initialization (empty data directory).
set -euo pipefail

APP_USER="${MONGO_APP_USERNAME:-i2p_app}"
APP_PASSWORD="${MONGO_APP_PASSWORD:?MONGO_APP_PASSWORD must be set for MongoDB init.}"
APP_DB="${MONGO_APP_DATABASE:-platform_i2p}"
ROOT_USER="${MONGO_INITDB_ROOT_USERNAME:?}"
ROOT_PASSWORD="${MONGO_INITDB_ROOT_PASSWORD:?}"

mongosh --quiet \
  --username "$ROOT_USER" \
  --password "$ROOT_PASSWORD" \
  --authenticationDatabase admin \
  <<EOF
db = db.getSiblingDB("${APP_DB}");
db.createUser({
  user: "${APP_USER}",
  pwd: "${APP_PASSWORD}",
  roles: [ { role: "readWrite", db: "${APP_DB}" } ]
});
print("Created MongoDB app user '${APP_USER}' with readWrite on '${APP_DB}'.");
EOF
