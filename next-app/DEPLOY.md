# People Nexa Docker candidate

Run these commands from the `next-app/` directory of a separate release checkout. The Compose project is `peoplenexa-candidate`. It publishes the candidate application on `127.0.0.1:3011` by default and keeps PostgreSQL on its own Docker network. The database volume belongs to the candidate project.

## Prepare an empty candidate database

Set a dedicated hexadecimal password once and keep this file for subsequent starts. Set `CANDIDATE_HTTP_PORT` in the file if port `3011` is already in use.

```bash
if [ ! -e .env.candidate ]; then
  CANDIDATE_PASSWORD=$(openssl rand -hex 32) || exit 1
  (umask 077; printf 'CANDIDATE_POSTGRES_PASSWORD=%s\n' "$CANDIDATE_PASSWORD" > .env.candidate)
  unset CANDIDATE_PASSWORD
fi
```

Validate the Compose service names, build, then run migrations explicitly before starting the application.

```bash
docker compose -p peoplenexa-candidate --env-file .env.candidate -f compose.candidate.yaml config --services
docker compose -p peoplenexa-candidate --env-file .env.candidate -f compose.candidate.yaml build app migrate
docker compose -p peoplenexa-candidate --env-file .env.candidate -f compose.candidate.yaml run --rm migrate
docker compose -p peoplenexa-candidate --env-file .env.candidate -f compose.candidate.yaml up -d --wait app
```

## Verify the candidate

```bash
curl --fail --silent --show-error --max-time 10 http://127.0.0.1:3011/api/health
curl --fail --silent --show-error --max-time 10 -o /dev/null http://127.0.0.1:3011/login
```

Use your configured loopback port in both checks. Health returns `200` when PostgreSQL is reachable and the core application tables are present. It returns `503` when the database is down or the schema is incomplete. The candidate starts with an empty workspace database. An authenticated smoke test requires an approved test account and data, and an HTTPS path for production session cookies.

Production data needs a separate compatibility check using a restored backup and the deployed build's migration history. The legacy and candidate databases use different identities and authentication records.

The existing root app owns eBioServer SOAP polling, the JSON callback at `/api/integrations/ebio/webhook`, and direct attendance-device traffic at `/iclock/`. Keep the polling job and both incoming paths on the existing service while validating an attendance migration. The candidate uses its own signed event format and explicitly distinguishes IN and OUT. Legacy eBioServer rows can use `INOUT`, which requires resolution before payroll use.

Plan a separate Nginx cutover after validating the candidate. Include the login domain, legacy wildcard tenant subdomains, attendance callback paths, static asset paths, and health probe in that review.
