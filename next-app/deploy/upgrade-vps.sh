#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

fail() { printf '%s\n' "$*" >&2; exit 1; }
note() { printf '\n%s\n' "$*"; }

revision=${1:-}
repository=${2:-/opt/peoplenexa}
[[ "$EUID" == 0 ]] || fail "Run this from the root shell on Apex."
[[ "$(hostname -s)" =~ ^[Aa][Pp][Ee][Xx]$ ]] || fail "This upgrade is for the Apex VPS."
[[ "$revision" =~ ^[0-9a-f]{40}$ ]] || fail "Provide the full People Nexa release commit."
[[ "$(git -C "$repository" rev-parse --verify "$revision^{commit}")" == "$revision" ]] ||
  fail "Fetch the requested release into the People Nexa repository first."

release=${revision:0:12}
project=peoplenexa-cutover
root=/opt/peoplenexa-cutover
app=${project}-app-1
db=${project}-db-1
worker=${project}-report-worker-1
image=${project}-app:${release}
migration_image=${project}-migrate:${release}
base=$(docker inspect --type container -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$app")
base=$(readlink -f -- "$base")
[[ "$base" == "$root/"* && -f "$base/.env.cutover" ]] ||
  fail "The existing People Nexa cutover environment could not be located."
[[ "$(docker port "$app" 3000/tcp)" == 127.0.0.1:3012 ]] ||
  fail "The expected People Nexa loopback binding on port 3012 was not found."
for container in "$app" "$db"; do
  [[ "$(docker inspect --type container -f '{{index .Config.Labels "com.docker.compose.project"}}' "$container")" == "$project" ]] ||
    fail "A container does not belong to the People Nexa cutover project."
done
[[ "$(docker inspect --type container -f '{{.State.Health.Status}}' "$db")" == healthy ]] ||
  fail "The cutover database is not healthy."

exec 9>"$root/.stage.lock"
flock -n 9 || fail "Another People Nexa release is already running."
vhost=$(readlink -f /etc/nginx/sites-enabled/peoplenexa)
cron=/etc/cron.d/peoplenexa-next-collector
[[ -f "$vhost" && -f "$cron" ]] || fail "The cutover virtual host or attendance job is missing."
grep -Fq '~^peoplenexa\.in: http://127.0.0.1:3012;' "$vhost" ||
  fail "The apex domain is not configured to use the expected cutover app."
grep -Fq 'http://127.0.0.1:3001;' "$vhost" ||
  fail "The expected legacy attendance upstream is missing."
routing_before=$(sha256sum -- "$vhost" "$cron")
old_id=$(docker inspect --type container -f '{{.Id}}' "$app")
old_image=$(docker inspect --type container -f '{{.Config.Image}}' "$app")
[[ "$old_image" == "${project}-app:"* ]] || fail "The current web container does not use a cutover release image."

public_url=https://peoplenexa.in
public=(curl --noproxy '*' --silent --show-error --fail --max-time 10
  --resolve peoplenexa.in:443:127.0.0.1 -H 'Cache-Control: no-cache')
[[ "$("${public[@]}" "$public_url/api/health")" == '{"status":"ok"}' ]] ||
  fail "The current public app did not pass its health check."

if [[ "$old_image" == "$image" ]]; then
  [[ "$(docker inspect --type container -f '{{.Config.Image}} {{.State.Running}}' "$worker")" == "$migration_image true" ]] ||
    fail "This release is serving traffic, but its report worker needs attention."
  note "People Nexa $release is already serving $public_url."
  exit 0
fi

mkdir -p -- "$root/releases" /var/backups/peoplenexa-migration
staging=$(mktemp -d "$root/releases/$release.XXXXXXXX")
backup=$(mktemp -d "/var/backups/peoplenexa-migration/upgrade-$release.XXXXXXXX")
builder=peoplenexa-upgrade-$release-$$
canary=peoplenexa-upgrade-$release-check
builder_created=0
canary_started=0
phase=build

cleanup() {
  local result=$?
  trap - EXIT
  if (( canary_started )); then docker stop --time 5 "$canary" >/dev/null 2>&1 || true; fi
  if (( builder_created )); then docker buildx rm "$builder" >/dev/null 2>&1 || true; fi
  if (( result != 0 )); then
    if [[ "$phase" == maintenance || ( "$phase" == public &&
      "$(docker inspect --type container -f '{{.Id}}' "$app" 2>/dev/null)" == "$old_id" ) ]]; then
      docker start "$old_id" >/dev/null && note "Restarted the previous app before exposing the new release."
    elif [[ "$phase" == public ]]; then
      printf '%s\n' "The new app may have accepted writes. Inspect this release before attempting rollback." >&2
    fi
    printf 'Upgrade stopped during %s. Backup directory: %s\n' "$phase" "$backup" >&2
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

git -C "$repository" archive "$revision" next-app | tar -x -C "$staging"
source_dir=$staging/next-app
compose=(env "CUTOVER_RELEASE=$release" docker compose -p "$project"
  --project-directory "$base" --env-file "$base/.env.cutover"
  -f "$source_dir/deploy/compose.cutover.yaml")
"${compose[@]}" config --quiet
printf '%s\n' "$old_image" > "$backup/previous-image"
printf '%s\n' "$staging" > "$backup/release-directory"

image_matches() {
  local actual
  actual=$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$1" 2>/dev/null) ||
    return 1
  [[ "$actual" == "$revision" ]] || fail "Image tag $1 is already occupied by a different build."
}

if ! image_matches "$image" || ! image_matches "$migration_image"; then
  memory=$(awk '/^MemAvailable:/ {print $2}' /proc/meminfo)
  [[ "${memory:-0}" -ge 3200000 ]] ||
    fail "The shared VPS has too little available RAM for a 3 GB build. Load the images built on another host."
  docker_root=$(docker info --format '{{.DockerRootDir}}')
  free_disk=$(df -Pk -- "$docker_root" | awk 'NR==2 { print $4 }')
  [[ "${free_disk:-0}" -ge 4194304 ]] ||
    fail "The Docker filesystem has less than 4 GB free for a new build."
  note "Building People Nexa $release with a dedicated CPU- and memory-limited builder."
  docker buildx create --name "$builder" --driver docker-container \
    --driver-opt memory=3g --driver-opt memory-swap=3g \
    --driver-opt cpu-quota=150000 --driver-opt cpu-period=100000 >/dev/null
  builder_created=1
  # Use the verified Webpack build and cap Next.js page workers.
  sed 's/^RUN npm run build$/RUN npm run db:generate \&\& CIRCLE_NODE_TOTAL=3 node node_modules\/next\/dist\/bin\/next build --webpack/' \
    "$source_dir/Dockerfile" > "$staging/Dockerfile"
  build=(docker buildx build --builder "$builder" --load --progress plain
    --label "org.opencontainers.image.revision=$revision" -f "$staging/Dockerfile")
  if ! image_matches "$migration_image"; then
    "${build[@]}" --target migrate --tag "$migration_image" "$source_dir"
  fi
  if ! image_matches "$image"; then
    "${build[@]}" --target app --tag "$image" "$source_dir"
  fi
  docker buildx rm "$builder" >/dev/null
  builder_created=0
fi
image_matches "$image"
image_matches "$migration_image"

phase=backup
note "Saving the production cutover database to $backup."
docker exec "$db" sh -ec 'exec pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -Z 3 --no-owner --no-acl' \
  > "$backup/database.dump"
[[ -s "$backup/database.dump" ]]
docker exec -i "$db" pg_restore --list < "$backup/database.dump" >/dev/null
[[ "$(sha256sum -- "$vhost" "$cron")" == "$routing_before" ]] ||
  fail "Routing or attendance configuration changed during preparation."
[[ "$(docker inspect --type container -f '{{.Id}}' "$app")" == "$old_id" ]] ||
  fail "The web container changed during preparation."

phase=maintenance
note "Pausing the People Nexa web app for the database migrations."
docker stop --time 15 "$old_id" >/dev/null
"${compose[@]}" run --rm --no-deps -T migrate </dev/null

note "Checking the upgraded app privately before serving traffic."
canary_started=1
"${compose[@]}" run -d --rm --no-deps --name "$canary" app </dev/null >/dev/null
ready=0
for attempt in {1..30}; do
  if docker exec "$canary" node -e '
    const base = "http://127.0.0.1:3000";
    Promise.all([fetch(base + "/api/health"), fetch(base + "/login?invitationAccepted=1")])
      .then(async ([health, login]) => {
        if (!health.ok || (await health.json()).status !== "ok" || !login.ok ||
            !(await login.text()).includes("Your workspace access is ready.")) process.exitCode = 1;
      }).catch(() => process.exitCode = 1);
  ' >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || fail "The private app check failed."
docker stop --time 5 "$canary" >/dev/null
canary_started=0

phase=public
note "Starting the new People Nexa app and report worker."
rollout_started=$(date -u '+%Y-%m-%dT%H:%M:%SZ')
"${compose[@]}" up -d --no-deps --wait --wait-timeout 100 app report-worker </dev/null
[[ "$(docker inspect --type container -f '{{.Config.Image}}' "$app")" == "$image" ]]
[[ "$(docker inspect --type container -f '{{.Config.Image}} {{.State.Running}}' "$worker")" == "$migration_image true" ]]
[[ "$("${public[@]}" "$public_url/api/health")" == '{"status":"ok"}' ]]
"${public[@]}" "$public_url/login?invitationAccepted=1" > "$backup/login-smoke.html"
grep -Fq 'Your workspace access is ready.' "$backup/login-smoke.html"
asset=$(grep -oE '/_next/static/[A-Za-z0-9/_~.%-]+\.css' "$backup/login-smoke.html" | sed -n '1p')
[[ -n "$asset" ]]
"${public[@]}" "$public_url$asset" >/dev/null

ready=0
heartbeat_sql="SELECT EXISTS(SELECT 1 FROM \"ReportWorkerHeartbeat\" WHERE id = 'scheduled-exports' AND healthy AND \"checkedAt\" >= '$rollout_started'::timestamptz);"
for attempt in {1..25}; do
  if docker exec "$db" sh -ec 'exec psql -XAtq -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$1"' _ \
    "$heartbeat_sql" |
    grep -Fxq t; then ready=1; break; fi
  sleep 2
done
[[ "$ready" == 1 ]] || fail "The app is live, but a recent healthy report-worker check was not found."
[[ "$(sha256sum -- "$vhost" "$cron")" == "$routing_before" ]] ||
  fail "The app is live, but routing or attendance configuration changed during the upgrade."
phase=complete
note "People Nexa $release is live at $public_url. Health, login, CSS and the report worker passed."
printf 'Production database backup: %s/database.dump\n' "$backup"
