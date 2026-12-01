#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$(readlink -f -- "$0")")"

lookback=${1:-7}
[[ "$lookback" == 7 || "$lookback" == 45 ]]
exec 9>.attendance-sync.lock
flock -n 9 || exit 0

docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' peoplenexa-db-1 \
  sh -ec 'exec psql -Xqw -U "$POSTGRES_USER" -d "$POSTGRES_DB" -v "expected_db=$POSTGRES_DB" -v "lookback_days=$1"' _ "$lookback" \
  < migration/collector-feed.sql 2>/dev/null \
| docker compose --env-file .env.cutover -f compose.cutover.yaml run --rm --no-deps -T migrate \
  node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON migration/sync-collector.mjs
