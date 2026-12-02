#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$(readlink -f -- "$0")")"

[[ "$(id -u)" == 0 && "$PWD" == /opt/peoplenexa-cutover/* ]] || {
  printf '%s\n' 'Run as root from a release directory inside /opt/peoplenexa-cutover.' >&2
  exit 1
}
exec 9>/opt/peoplenexa-cutover/.stage.lock
flock -n 9
[[ ! -e .stage-complete ]] || { printf '%s\n' 'This release has already been staged.'; exit 0; }

release=$(cat RELEASE)
[[ "$release" =~ ^[a-f0-9]{7,40}$ ]]
[[ "$(docker inspect --type container -f '{{index .Config.Labels "com.docker.compose.project"}}' peoplenexa-db-1)" == peoplenexa ]]
[[ "$(docker inspect --type container -f '{{.State.Health.Status}}' peoplenexa-app-1)" == healthy ]]
[[ "$(docker inspect --type container -f '{{.State.Health.Status}}' peoplenexa-db-1)" == healthy ]]
if [[ ! -f .env.cutover ]]; then
  [[ -z "$(docker ps -a --filter 'label=com.docker.compose.project=peoplenexa-cutover' --format '{{.Names}}')" ]]
  [[ -z "$(ss -H -ltn 'sport = :3012')" ]]
  printf 'CUTOVER_RELEASE=%s\nCUTOVER_POSTGRES_PASSWORD=%s\n' "$release" "$(openssl rand -hex 32)" > .env.cutover
fi
[[ "$(sed -n 's/^CUTOVER_RELEASE=//p' .env.cutover)" == "$release" ]]
sha256sum -c SHA256SUMS
if ! docker image inspect "peoplenexa-cutover-app:$release" "peoplenexa-cutover-migrate:$release" >/dev/null 2>&1; then
  docker load -i images.tar.gz
fi
if ! grep -q '^CUTOVER_DOCKER_SUBNET=' .env.cutover; then
  subnet=$(python3 pick-network-subnet.py)
  printf 'CUTOVER_DOCKER_SUBNET=%s\n' "$subnet" >> .env.cutover
fi
compose=(docker compose --env-file .env.cutover -f compose.cutover.yaml)
"${compose[@]}" up -d --wait --wait-timeout 65 db
"${compose[@]}" run --rm --no-deps -T migrate </dev/null

backup=/var/backups/peoplenexa-migration/cutover-"$release"
mkdir -p -m 0700 "$backup"
[[ "$(stat -c %a "$backup")" == 700 ]]
if [[ ! -f "$backup/database.dump.sha256" ]]; then
  [[ "$(df -Pk "$backup" | awk 'NR == 2 {print $4}')" -ge 4194304 ]]
  docker exec peoplenexa-db-1 sh -ec 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 3 --no-owner --no-acl' \
    > "$backup/database.dump.partial"
  [[ -s "$backup/database.dump.partial" ]]
  mv -- "$backup/database.dump.partial" "$backup/database.dump"
  (cd -- "$backup" && sha256sum database.dump > database.dump.sha256)
fi
(cd -- "$backup" && sha256sum -c database.dump.sha256)

snapshot="peoplenexa-cutover-snapshot-${release}"
if ! docker inspect --type container "$snapshot" >/dev/null 2>&1; then
  docker run -d --name "$snapshot" --network none --label peoplenexa.purpose=private-cutover-snapshot \
    --memory 768m --cpus 1.5 --pull never -e POSTGRES_DB=legacy_snapshot -e POSTGRES_USER=snapshot \
    -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
else
  [[ "$(docker inspect --type container -f '{{.HostConfig.NetworkMode}}/{{index .Config.Labels "peoplenexa.purpose"}}' "$snapshot")" == \
    none/private-cutover-snapshot ]]
  docker start "$snapshot" >/dev/null
fi
trap 'docker stop -t 10 "$snapshot" >/dev/null' EXIT
for attempt in {1..30}; do
  if docker exec "$snapshot" pg_isready -q -h 127.0.0.1 -U snapshot -d legacy_snapshot; then break; fi
  [[ "$attempt" != 30 ]] || { printf '%s\n' 'Snapshot database did not start.' >&2; exit 1; }
  sleep 1
done
if [[ ! -f "$backup/.snapshot-restored" ]]; then
  docker exec -i "$snapshot" pg_restore --single-transaction --exit-on-error --no-owner --no-privileges \
    -U snapshot -d legacy_snapshot < "$backup/database.dump"
  touch "$backup/.snapshot-restored"
fi

read_snapshot() {
  docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' "$snapshot" psql -Xqw -U snapshot -d legacy_snapshot < "$1"
}
read_snapshot cutover-fingerprint.sql > "$backup/snapshot.fingerprint"
[[ "$(wc -l < "$backup/snapshot.fingerprint")" == 28 ]]

if [[ ! -s "$backup/core-result.json" ]]; then
  read_snapshot migration/legacy-export.sql 2>/dev/null \
  | "${compose[@]}" run --rm --no-deps -T migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
      migration/load-legacy-core.mjs --cutover > "$backup/core-result.json.partial"
  mv -- "$backup/core-result.json.partial" "$backup/core-result.json"
fi
if [[ ! -s "$backup/operations-result.json" ]]; then
  read_snapshot migration/legacy-operations-export.sql 2>/dev/null \
  | "${compose[@]}" run --rm --no-deps -T migrate node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON \
      migration/load-legacy-operations.mjs --apply > "$backup/operations-result.json.partial"
  mv -- "$backup/operations-result.json.partial" "$backup/operations-result.json"
fi
cat "$backup/core-result.json" "$backup/operations-result.json"

bash ./sync-vps-attendance.sh 45
"${compose[@]}" up -d --wait --wait-timeout 100 app report-worker
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:3012/api/health | grep -Fx '{"status":"ok"}'
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:3012/login | grep -F 'People Nexa' >/dev/null
printf '%s\n' "$backup" > .stage-complete
printf '%s\n' 'Candidate imported and ready on 127.0.0.1:3012. Public traffic is on the existing site.'
