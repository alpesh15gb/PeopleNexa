#!/usr/bin/env bash
set -euo pipefail
umask 077
cd -- "$(dirname -- "$(readlink -f -- "$0")")"

[[ "$(id -u)" == 0 && "$PWD" == /opt/peoplenexa-cutover/* ]]
expected=${1:?Pass the verified SHA-256 of the existing People Nexa virtual host}
[[ "$expected" =~ ^[a-f0-9]{64}$ ]]
exec 9>/opt/peoplenexa-cutover/.stage.lock
flock -n 9
[[ -s .stage-complete && ! -e .live ]]
backup=$(cat .stage-complete)
[[ "$backup" == /var/backups/peoplenexa-migration/cutover-* && -s "$backup/snapshot.fingerprint" ]]
vhost=$(readlink -f /etc/nginx/sites-enabled/peoplenexa)
[[ "$vhost" == /etc/nginx/sites-available/peoplenexa || "$vhost" == /etc/nginx/sites-enabled/peoplenexa ]]
[[ "$(sha256sum "$vhost" | awk '{print $1}')" == "$expected" ]]
cron_file=/etc/cron.d/peoplenexa-next-collector
[[ ! -e "$cron_file" && "$PWD" =~ ^/opt/peoplenexa-cutover/[a-z0-9-]+$ ]]
[[ "$(docker inspect --type container -f '{{.State.Health.Status}}' peoplenexa-cutover-app-1)" == healthy ]]
[[ "$(docker inspect --type container -f '{{.State.Health.Status}}' peoplenexa-app-1)" == healthy ]]

verify_source() {
  docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' peoplenexa-db-1 \
    sh -ec 'exec psql -Xqw -U "$POSTGRES_USER" -d "$POSTGRES_DB"' < cutover-fingerprint.sql > "$backup/live.fingerprint"
  if ! cmp -s "$backup/snapshot.fingerprint" "$backup/live.fingerprint"; then
    printf '%s\n' 'Employee, configuration, leave, or payroll data changed after the snapshot. A fresh import is required.' >&2
    return 1
  fi
}

verified_request=(curl --silent --show-error --max-time 10 --resolve peoplenexa.in:443:127.0.0.1)
webhook_url=https://peoplenexa.in/api/integrations/ebio/webhook
cron_url=https://peoplenexa.in/api/cron/ebioserver-pull
webhook_before=$("${verified_request[@]}" -o /dev/null -w '%{http_code}' "$webhook_url")
cron_before=$("${verified_request[@]}" -o /dev/null -w '%{http_code}' "$cron_url")
[[ "$webhook_before" =~ ^(4[0-9]{2}|2[0-9]{2})$ && "$cron_before" =~ ^(4[0-9]{2}|2[0-9]{2})$ ]]
verify_source
bash ./sync-vps-attendance.sh 7
cp --preserve=all -- "$vhost" "$backup/nginx-before-cutover"
next=$(mktemp /etc/nginx/.peoplenexa-cutover.XXXXXXXX)
cp --preserve=mode,ownership -- "$vhost" "$next"
python3 render-vhost.py "$vhost" > "$next"
next_hash=$(sha256sum "$next" | awk '{print $1}')
swapped=0
installed_cron=0
rollback() {
  local result=$?
  if [[ "$result" != 0 && "$swapped" == 1 ]]; then
    if [[ "$(sha256sum "$vhost" | awk '{print $1}')" == "$next_hash" ]]; then
      cp --preserve=all -- "$backup/nginx-before-cutover" "$next"
      mv -T -- "$next" "$vhost"
      nginx -t && systemctl reload nginx
      printf '%s\n' 'Restored the previous People Nexa upstream.' >&2
    else
      printf '%s\n' 'The virtual host changed during the switch. Inspect it before rolling back.' >&2
    fi
  fi
  if [[ "$result" != 0 && "$installed_cron" == 1 ]]; then
    rm -f -- "$cron_file"
  fi
  rm -f -- "$next"
}
trap rollback EXIT
mv -T -- "$next" "$vhost"
swapped=1
nginx -t
systemctl reload nginx

ready=0
for attempt in {1..12}; do
  response=$("${verified_request[@]}" --fail https://peoplenexa.in/api/health) || response=
  if [[ "$response" == '{"status":"ok"}' ]]; then ready=1; break; fi
  sleep 1
done
[[ "$ready" == 1 ]]
[[ "$("${verified_request[@]}" -o /dev/null -w '%{http_code}' "$webhook_url")" == "$webhook_before" ]]
[[ "$("${verified_request[@]}" -o /dev/null -w '%{http_code}' "$cron_url")" == "$cron_before" ]]
"${verified_request[@]}" --fail https://peoplenexa.in/login > "$backup/login-smoke.html"
grep -F 'People Nexa' "$backup/login-smoke.html" >/dev/null
asset=$(grep -oE '/_next/static/[A-Za-z0-9/_~.%-]+\.css' "$backup/login-smoke.html" | sed -n '1p')
[[ -n "$asset" ]]
"${verified_request[@]}" --fail "https://peoplenexa.in$asset" >/dev/null

verify_source
cat > "$backup/attendance.cron" <<EOF
*/15 * * * * root /bin/bash $PWD/sync-vps-attendance.sh 7 | /usr/bin/logger -t peoplenexa-next-collector
23 2 * * * root /bin/bash $PWD/sync-vps-attendance.sh 45 | /usr/bin/logger -t peoplenexa-next-collector
EOF
install -m 0644 -o root -g root -- "$backup/attendance.cron" "$cron_file"
installed_cron=1
printf '%s\n' "$next_hash" > .live
printf '%s\n' 'People Nexa is serving https://peoplenexa.in with the existing attendance endpoints.'
