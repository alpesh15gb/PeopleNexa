# People Nexa

People Nexa is an HR workspace built with Next.js App Router, PostgreSQL 17, and Prisma 7.

## Run locally

From the project directory, with Node.js 22 and Docker running:

```powershell
Copy-Item .env.example .env
npm ci
docker compose up -d --wait postgres
npm run db:generate
npm run db:migrate
npm run db:seed
npm run dev
```

Open [the local sign-in page](http://127.0.0.1:3000/login). The project binds the development app and the Docker database to loopback. PostgreSQL uses host port `55432`. Use `docker compose stop postgres` to stop PostgreSQL while keeping the local data.

## Demo workspace

The seed creates synthetic employees in People Nexa Demo and a separate Harbor workspace for testing tenant scoping. People Nexa Demo uses the existing `northstar` slug and demo accounts for compatibility. Demo accounts use the password in `SEED_DEMO_PASSWORD`, which defaults to `NorthstarDemo!42` in the example environment.

| Sign-in | Workspace role |
| --- | --- |
| `admin@northstar.test` | Workspace administrator |
| `hr@northstar.test` | HR administrator |
| `manager@northstar.test` | Manager |
| `employee@northstar.test` | Employee |
| `admin@harbor.test` | Harbor workspace administrator |

The demo hint appears on sign-in when `SHOW_DEMO_LOGIN=1`. Keep demo accounts and this setting in local development.

## Workflows

- **Administration and people**. Sign in, manage employee accounts and one-time invitations, reset passwords, edit organization settings, manage workspace roles, and view the audit log. The employee directory supports search, filters, editing, and restricted contact information.
- **Company hierarchy**. Open **People → Company hierarchy**, select an employee, and set who they report to. Use the chart to follow the reporting chain, find staff by branch or site and department, and open a targeted invitation or existing role assignment when your role permits it.
- **Workforce**. Request and approve leave, file general and hiring requests, submit project timesheets, clock in and out, review attendance, and publish roster shifts. The inbox links to tasks and review queues in the signed-in user's scope.
- **Recruitment and development**. Publish vacancies, accept applications on the public careers page, move candidates through hiring and preboarding, assign onboarding checklists and training, and manage goals, OKRs, appraisals, Pulse reviews, development plans, and nine-box placements.
- **Employee services**. Save and schedule CSV reports, publish surveys, review confidential feedback and discipline cases, register signed webhook connections, and publish custom forms with versioned approvals.
- **Payroll**. Review monthly attendance by branch and department, lock the inputs, and choose between an attendance CSV for another system and a native INR payroll register.

## Local delivery and workers

The development mailbox writes invitations and reset messages to `%USERPROFILE%\.people-nexa\dev-mail` on Windows. Set `PEOPLE_NEXA_DEV_MAIL_DIR` to give an isolated local test instance its own mailbox. Treat these folders as private. For production delivery, set `PEOPLE_NEXA_ORIGIN` to the app's HTTPS origin and configure `IDENTITY_MAIL_WEBHOOK_URL` and `IDENTITY_MAIL_WEBHOOK_TOKEN` for your email service.

On-demand reports start processing after the request completes. Run `npm run reports:run` for one scheduled worker pass or `npm run reports:worker` to keep the worker running. Scheduled CSV exports appear in the report owner's export history.

Set `PEOPLE_NEXA_WEBHOOK_KEY` to a private random value before creating signing keys. The Integrations screen shows the signing instructions and event history for each connection. Signed `attendance.punch` events add to the employee's punch history and repeated event IDs are handled idempotently. Other event types enter the inbound log.

## Goals and OKRs

A standard goal tracks a manually reported percentage. An OKR objective tracks one or more key results, each with a starting value, target, unit, and relative weight. A target can be higher or lower than the starting value. Key result definitions are editable while the objective is a draft or has been returned for changes.

Submit the objective for independent approval before recording key result check-ins. Each check-in keeps the old value, new value, and note. Objective progress is the weighted average of key result progress. The objective reaches 100% when every target is met, and a later correction can reopen it.

## India payroll

Open **Finance → Payroll** with a workspace role that has **Manage payroll and download payroll files**. Choose a month, review exceptions, and lock attendance after the month ends in India. The review uses IST calendar months and identifies the UTC attendance weeks that need approval. When a correction spans a month boundary, Finance reviews the attributable time instead of prorating the weekly correction.

The attendance CSV contains the included employees, their branch and department, reviewed worked minutes, approved leave minutes, and overtime minutes. Overtime is already part of worked time. The native path uses effective-month recurring pay and one-time adjustments, then freezes and exports a gross-to-net INR register. Finance enters and confirms deductions and any proration or overtime pay amounts. Automatic statutory calculations, payslips, filing, provider-specific transmission, and bank payments remain separate work.

## Implementation scope

The local build covers the core workflows from all six phases. Tenant restrictions are enforced by application queries, scoped grants, and database constraints. Deployment with PostgreSQL row-level security requires a separate runtime role and transaction-scoped tenant context.

Request Desk supports direct processing and one- or two-stage approval. Attendance uses UTC weekly periods and supports signed clock events. Roster supports weekly and monthly views. Device-specific attendance connectors and provider-specific payroll, calendar, LMS, and email delivery require external configuration or adapters. The build also leaves recurring rosters and review cycles, configurable hiring pipelines, résumé storage, and external candidate onboarding forms for further work.

`npm run typecheck` checks the TypeScript project. `npm run build` generates Prisma Client and builds the production bundle.
