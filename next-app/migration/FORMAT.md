# People Nexa legacy snapshot export

`legacy-export.sql` reads an isolated PostgreSQL restore of the legacy app at commit `21b10d1`. Use a client with read access only and the database name `legacy_snapshot`. The script uses one repeatable-read, read-only transaction with bounded lock, statement and idle timeouts. It rolls the transaction back when finished.

Run the export and verifier on the host that holds the isolated snapshot. Use Node.js 22.18 or newer and a local database connection with read access. From the `next-app` directory:

```bash
set -o pipefail
psql --no-psqlrc --quiet --no-password --dbname=legacy_snapshot --file=migration/legacy-export.sql \
  | node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON migration/verify-export.mjs
```

The verifier prints aggregate counts only and makes no database changes. An exit code of 0 means this stream passed the checks. Exit 2 means the stream is complete and still has unresolved mappings or records awaiting reconciliation. Exit 1 means verification failed. Keep the SQL output out of terminal output, build logs, shell tracing and shared files. The stream contains personal information and password hashes.

## Stream contract

Each line is a JSON object with a `kind` string and a `data` object. The first line is `manifest`. Its data contains `version: 1`, `source: "legacy_snapshot"`, `commit: "21b10d1"`, and the UTC `exportedAt` timestamp. Consume it only with a validator for this version. Each entity retains its legacy `sourceId`. Tenant-owned entities include `tenantSourceId`. Other `*SourceId` fields are legacy references. UTC instant fields are ISO 8601 strings with an explicit offset. Date-only fields are `YYYY-MM-DD`. Fields marked optional by the source are represented as JSON null.

| Kind | Data |
| --- | --- |
| `tenant` | Workspace slug, code, domain, name, status, plan, seats, subscription expiry, scoped contact and profile fields, workspace time zone, and timestamps. |
| `license` | Plan, seats, start, expiry and creation dates. |
| `tenantModule` | Module name, enabled state and modification date. |
| `location` | Name, code, active state and timestamps. |
| `branch` | Name, code, address, default state, location reference and timestamps. |
| `department` | Name, description and timestamps. |
| `designation` | Name, normalized name, active state and timestamps. Legacy employees have a position string. Resolving it to a designation is a destination decision. |
| `employee` | Employee number, device code, names, work and personal email, phone, position, joining date, employment mode and nature, status, login-only flag, branch/location/department/manager/shift references and timestamps. |
| `identity` | One candidate per employee with a stored credential. Includes the employee source ID, employee number and work email, legacy role/status, login-only and must-change-password flags, source scope references, assignment-pending flag, source login identifier availability, eligibility, hold reasons and bounded bcrypt material. |
| `attendanceDay` | Original attendance ID, employee/branch/shift references, IST work date, UTC clock endpoints, derived worked minutes, status, finalized/review state, late and overtime minutes and timestamps. |
| `summary` | Terminal version and `counts` for each entity kind, including zero, plus named `outsideProjection` counts. |

Validate the complete stream against `summary.data.counts` before applying changes. A missing summary, inconsistent count, duplicate identity, cross-tenant relationship, or source error requires investigation. Source IDs and references must stay tenant-scoped. `outsideProjection` counts indicate where a decision or additional migration is needed before cutover. Some counts aggregate related source tables. They carry no record data.

The attendance work date comes from the source day key in Asia/Kolkata. A valid pair of recorded endpoints without a review flag can yield a rounded span of at most 14 hours. This span is historical and must not be used as a payroll inputs ledger. Missing, reversed, excessively long or flagged spans produce null worked minutes and still retain available endpoints and original status.

## Access and migration review

A source-eligible candidate passed the exported sign-in checks as of the snapshot time. Destination migration must still resolve its unique login identifier, role and access scope. The bcrypt field is populated only for source-eligible candidates whose stored bcrypt has version 2a, 2b or 2y and cost 04–12. Inactive employees or tenants, expired licenses, pending assignments, missing or invalid manager scopes, unavailable source login identifiers and unsupported hashes produce explicit holds. No held hash leaves the snapshot.

Branch managers are scoped to their assigned branch. Location managers are scoped to their assigned location, with an employee's branch location authoritative when the employee has a branch. Preserve login-only and must-change-password behavior. A legacy role, position, manager relationship, or module flag alone cannot justify a wider grant. Legacy platform operator accounts, session state, and other instance secrets require separate provisioning. No platform-admin credentials or session signing material are exported.

Payslips and documents are excluded. Outside the initial row projection are location profile details, salary components and statutory identifiers, bank details, exact historical leave and payroll ledgers, raw attendance punches and ingress history, shifts/rosters/holidays, device or biometric enrollment and access rules, configuration snapshots, third-party endpoint secrets, and additional HR operational modules. Their records stay in the legacy data pending reconciliation. Free-form employee metadata, tenant config JSON, attendance JSON, GPS/selfies, personal legal identifiers and unrecognized credential material are deliberately outside this export.

## Load the core projection

Apply the release's Prisma migrations to an empty, isolated destination database. Supply its private URL in `LEGACY_TARGET_DATABASE_URL`. Use `--rehearsal` with database `peoplenexa_rehearsal` or `--cutover` with database `peoplenexa_cutover`. Run from the `next-app` directory on the host holding the snapshot.

```bash
set -o pipefail
psql --no-psqlrc --quiet --no-password --dbname=legacy_snapshot --file=migration/legacy-export.sql \
  | node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON migration/load-legacy-core.mjs --rehearsal
```

The loader retains employee numbers and stable source-to-target IDs. It writes organization settings, employees, manager assignments, eligible sign-ins, and historical attendance. The location manager role uses the original assigned location. Each employee retains both their assigned location and the location resolved through their branch. A branch without a location does not fall back to the employee's assigned location for scope.

The loader writes account holds and source metadata to the private crosswalk. A held account has no active user. Bcrypt hashes are used only in active user credential records. Review counts identify unsupported eligibility mappings. Cutover mode refuses an eligible hold or any active workspace without a mapped administrator.

All writes are in one transaction and rollback if the snapshot is incomplete or fails verification. After a committed load, the empty-database guard blocks a repeat on that database. Rehearse a fresh snapshot against a separate empty database. Review the aggregate output for unresolved records and complete operational data and attendance feed checks before routing live traffic.
