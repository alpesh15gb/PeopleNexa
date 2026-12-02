# People Nexa VPS cutover

The cutover project uses a new PostgreSQL volume and listens at `127.0.0.1:3012`. Staging selects a private Docker subnet by comparing existing Docker networks and IPv4 host routes. The existing People Nexa project on port 3001 continues handling eBioServer, iClock, legacy cron, and wildcard tenant routes. The deployment changes one Nginx virtual host after the database import and local health checks pass.

The release archive contains the app and migration images tagged with the Git revision, a `RELEASE` file, the contents of this directory, the two source exports and collector SQL under `migration/`, and `SHA256SUMS`. Keep shell files in LF format. Extract a verified bundle in a new directory under `/opt/peoplenexa-cutover/`.

- Run `bash stage-vps.sh` to verify the release, save and restore a private snapshot, run the imports, sync device attendance, and start the candidate. Payslips and documents are skipped.
- Run `bash switch-vps.sh <existing-vhost-sha256>` to verify the source snapshot still matches, switch web traffic for `peoplenexa.in`, and verify the new login, static assets, and legacy integration routes. A failed routing check restores the original upstream.
- The scheduled attendance job reads the latest eight IST calendar dates every 15 minutes and refreshes 46 dates nightly. It reports unmapped employees in the system log under `peoplenexa-next-collector`. Earlier records are retained as history. Existing device enrollment still uses the existing collector.
- The `report-worker` service uses the migration image from the same release. After applying database migrations when updating an existing deployment, run `docker compose --env-file .env.cutover -f compose.cutover.yaml up -d app report-worker`. The Reports page shows the most recent continuous worker check. Check `docker compose --env-file .env.cutover -f compose.cutover.yaml logs report-worker` for worker errors. Scheduled exports appear in the owner's export history.

Legacy payroll and leave records appear in their history views. Set native pay profiles and leave policies before using the new workflows. For production invitations and email password resets, configure `IDENTITY_MAIL_WEBHOOK_URL` and `IDENTITY_MAIL_WEBHOOK_TOKEN` in the private release environment. The legacy-password sign-in and required password-change flow run in the app.

The pre-switch virtual host, import counts, and backup are stored under `/var/backups/peoplenexa-migration/cutover-<revision>`. If rolling back after people have started using the new app, first retain its database and account for any new changes.
