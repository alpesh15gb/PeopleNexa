# Import legacy payroll and leave history

Use the private production backup restore or a disposable copy of that restore. Apply the candidate migrations and load the core legacy records before importing payroll and leave history. The operations loader uses the core import's tenant and employee mappings.

From the candidate application directory, run both commands on the host that holds the restored source data.

```bash
set -o pipefail
psql -Xqw --dbname=legacy_snapshot --file=migration/legacy-operations-export.sql \
  | node migration/load-legacy-operations.mjs --apply
```

Set `DATABASE_URL` in the loader environment to the already migrated `peoplenexa_rehearsal` or `peoplenexa_cutover` database. Run the loader with `--verify-only` to validate the stream without connecting to a database. The loader prints counts and rolls back the import if a record has no matching source mapping or if counts differ. It requires an empty operations archive. It rejects a repeat import to the same archive.

The PostgreSQL stream contains bank account details and compensation information. Pipe it directly on the server and capture only the loader's counts. Copying the migration scripts to the server requires no HR data. The candidate app image has the generated Prisma client and can run the loader when the scripts are mounted at `/app/migration` with a read-only bind mount.

Payroll history shows the original runs and settlement status. The private archive contains source payroll inputs, policies, and bank account records. It skips payslip IDs, duplicated payslip results, and document data. A month with an archived run other than a cancelled run is protected from another payroll run in the candidate.

Leave balance history shows the legacy day balances, with the existing employee access scope. Legacy leave plans, balance import batches, requests, and policy allocations retain their original values in the private archive. Confirm applicable rules and opening allowances when configuring the candidate's annual leave policies. Confirm recurring pay, statutory deductions, and settlement rules when setting up a new native payroll month.
