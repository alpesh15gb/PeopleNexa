# People Nexa workflow audit

The priority is to make the same reporting relationship useful across onboarding, time approvals, goal reviews and reports. Keep three decisions explicit in every workflow. An employee's manager sets their reporting line. Their workspace role sets what they can do. A branch or site assignment sets the organizational area they can operate in when the role uses that scope.

The audit covers the Next.js application, Prisma models, deployment configuration, the supplied hierarchy and self-service reference, and primary product documentation. It does not use live employee credentials or assume the organization chart in the reference applies to People Nexa's workspaces.

## Hierarchy

The reference shows leadership at the top, labeled groups, and reports at several depths on one canvas. It includes unfilled leadership positions. People Nexa had a searchable directory and a secure, two-level reporting view with profile and access links. It stored a single employee-to-manager relation with cycle protection. Selecting one employee was necessary to discover another level. The imported system's location scope also depends on actual assignment records, while native branch and site names are available as plain-text profile fields. Evidence in `src/modules/people/hierarchy-view.ts`, `hierarchy-actions.ts`, `reporting.ts`, `src/lib/access.ts` and `prisma/models/legacy.prisma`.

The local update adds a company chart with two, three or four visible levels, expandable branches and optional group labels such as Regional Heads, Technical Advisors or Central Functions. The same manager relationship drives the direct-team view and existing approval permissions. A chart group is display metadata. It does not assign a role or expand access. Admins can maintain the manager and group in the employee panel. The panel also distinguishes missing work email, password-change requirements, pending invitations and suspended access. The supplied names and portraits are not imported.

Remaining hierarchy work:

- **P1.** Give administrators a settable chart root and a clear list of unassigned staff. Add vacant positions as separate chart records with no user account or approval authority. Include a move preview that lists the change to direct reports and pending approval routing before a reorganization.
- **P1.** Represent region, branch, site and department with durable IDs and explicit ownership assignments. A site manager can cover approved sites, and a branch manager can cover a branch's authorized sites. Validate edits and exports using the same tenant and assignment scope. A chart label, employee job title or unrestricted text field cannot confer access.
- **Acceptance.** Change an employee's manager and verify the new reporting path and direct-team approvals. Reject self-management, descendants, stale edits and cross-workspace IDs. A new manager sees only the employees covered by their grant. A vacant role has no sign-in or approver. A manager's first view opens at their visible team, and the chart remains usable on a phone and with keyboard navigation.

## Timesheets and project time

Before the update, People Nexa accepted a single minutes value per entry and showed individual rows. A correction meant deleting and recreating a row. The module already had draft, submit, approve and return transitions, tenant-aware project checks and a daily 24-hour cap. The list still caps results without a team queue and the project catalog only creates basic projects. Time, Attendance and Payroll have different source records and currently run separately. Evidence in `src/app/(workspace)/w/[workspaceSlug]/time`, `src/modules/workforce/time-actions.ts`, `src/modules/services/report-engine.ts` and `prisma/models/workforce.prisma`.

The local update adds Hours and Minutes fields, Monday–Sunday totals and in-place editing for Draft and Returned entries. It stores integer minutes, accepts old minute-only submissions, rejects stale mutations and keeps the existing week keys. Date-entry eligibility uses the workspace time zone. Entering 1 hour 30 minutes records 90 minutes.

| Priority | Workflow | Completion criteria |
| --- | --- | --- |
| P1 | My Timesheet | Open the current week, add a project and activity, enter time, save, then submit. Show each day and week total, status and any return reason. Let the employee repair a returned entry in place. Preserve entered values on validation errors. |
| P1 | Team Review | Give supervisors a queue filtered by week, project, team or site, and status. Show submitted, overdue and missing sheets. Link directly to the sheet from Inbox. Review approved hours and context before approving or returning with a reason. Recheck routing at the time of approval. |
| P1 | Project setup and reporting | Maintain active projects and project activities, archive them without changing history, and export approved time by project, activity, employee and period. Identify pending and returned time separately. |
| P2 | Start and end times | Add optional start/end entry and a timer after duration entry works reliably. Capture time zone and date, prevent overlaps within the same person's entries, split overnight intervals explicitly, and require a correction record for approved time. |
| P2 | Attendance and payroll reconciliation | Compare project hours with attendance as a review aid. Add a payroll transfer only after approving which hours qualify for pay, who signs off, and which source wins on duplicates. Reconcile totals before sending them to payroll. |

Test 0h 01m, 1h 30m, a full 24h day, a day exceeding 24h, overlap in interval mode, overnight work, a workspace date boundary, edits from two tabs, archived projects, a manager transfer, mobile layouts and matching totals in exports. Benchmark weekly entries, project/activity selection, and review queues in the vendor guides. [OrangeHRM timesheet entry](https://help.orangehrm.com/hc/en-us/articles/5019188921369-How-to-submit-your-timesheets) · [OrangeHRM approval](https://help.orangehrm.com/hc/en-us/articles/5053889104921-How-to-approve-or-reject-employee-timesheets) · [Harvest weekly time entry](https://support.getharvest.com/hc/en-us/articles/360048687531-Track-and-edit-time-in-the-Week-view)

## Goals, OKRs, performance and Pulse

Prioritize the review queue and evaluator assignment before expanding scoring or dashboards. Give individual goals a draft-to-close flow. Keep each OKR's target, measurement, progress notes and final result explicit. Formal performance reviews need defined cycles, assigned evaluators, deadlines, publication and acknowledgement. Pulse should support lighter check-ins with clear visibility and follow-up. See the [goals and performance audit](goals-and-performance-audit.md) for source evidence, role journeys, design decisions and acceptance tests.

## Manager and employee logins

The legacy import gave staff and tenant administrators their respective accounts and kept the two imported location managers on narrow assignment-based access. It did not create the normal Manager role in those workspaces. The local migration provides that standard role for imported workspaces while keeping existing memberships and grants intact. A reporting line never promotes an employee's account. Evidence in `migration/load-legacy-core.mjs`, `prisma/workspace-grants.ts`, `src/modules/identity` and `src/app/(workspace)/w/[workspaceSlug]/admin/roles`.

| Journey | Operator action | Expected access |
| --- | --- | --- |
| New employee | Create the employee with a valid work email and send an Employee invitation. | Accept their one-time link and set a password. Access their own profile, time, goals and reviews when enabled. |
| New manager | Assign their direct reports. Select Manager when inviting the person. | See their own work and review the employees they directly supervise. No unrelated team or payroll access by default. |
| Existing employee promoted | Change their role in Admin → Roles and update their reporting lines. | Preserve their existing sign-in. Show the change in the audit trail and recalculate access immediately. |
| Imported location manager | Keep the existing login and inspect the assigned location. | See the authorized location's roster and eligible attendance records. This imported role is distinct from the standard Manager role. |
| CEO, branch or site lead | Apply an approved access policy after setting their reporting and operational assignments. | Scope each permission according to the role. Company totals, private records, approvals and payroll each require separate authorization. |

P0 production readiness requires configuring transactional email and verifying real delivery with a nominated test address. The application can authenticate imported accounts and enforce first-login password changes. Email invitations and forgot-password delivery require a configured provider. Test activation, resend, expiry, revocation, suspended employees, reset session revocation and generic reset responses. Add a verified workflow for changes to the email used to sign in, since editing the employee's contact record currently updates a different field. Add a workspace picker for users with multiple memberships and a review queue for imported accounts on hold. Preserve least-privilege access and one-time reset tokens. [OWASP password reset guidance](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) · [OrangeHRM role management](https://help.orangehrm.com/hc/en-us/articles/57293032488473-How-to-Add-Manage-User-roles-HR-Admin)

## Reports

The original builder only produced an employee directory CSV. The local revision adds roster, goals and OKRs, formal review progress, and shared Pulse templates. Each template has a scoped preview, department and location filters, employment status, and a labeled date range. Saved reports can run on demand or repeat daily or weekly. Download links expire after seven days. The new Compose worker processes schedules, retries jobs left running by an interrupted worker, and clears expired files. The current live release still needs the updated migration image and worker service. Evidence in `src/app/(workspace)/w/[workspaceSlug]/reports`, `src/modules/services/report-data.ts`, `src/modules/services/report-engine.ts`, `prisma/report-worker.ts` and `deploy/compose.cutover.yaml`.

| Priority | Report | Default data and filters |
| --- | --- | --- |
| P0 | Export operations | The page shows readiness and the last continuous worker check. Deploy the dedicated worker and verify due schedules, expiry and recovery after a restart. |
| P1 | Directory and headcount | The roster covers employment status, start date, department and location. Define the headcount metric and login-only exclusions before adding movement and headcount summaries. |
| P1 | Project hours and timesheet exceptions | Show approved minutes and time display, plus missing, submitted and returned sheets separately. Filter by period, project, activity, team, employee and status. |
| P1 | Goals and OKRs | The report covers non-draft goals, due dates, workflow status, progress and key result counts. Add health and last check-in when those metrics have a defined reporting policy. |
| P1 | Appraisal completion | The report covers open and closed review cycles, submission progress, publication and acknowledgment. Add aggregate completion totals for HR. |
| P2 | Pulse trends | The report covers shared check-ins and follow-up progress. A future aggregate needs a minimum group size and a definition of expected participation. |

Keep preview and export in agreement. Recheck both report permission and source-module permission at generation and download. Test tenant isolation, manager transfers, staff deactivation, cross-department scopes, expiry and CSV formula handling. Include date range, time zone, data freshness and applied filters in each report. [OrangeHRM timesheet exports](https://help.orangehrm.com/hc/en-us/articles/18363086279321-How-to-Export-Timesheet-Data) · [OrangeHRM employee goals and OKRs report](https://help.orangehrm.com/hc/en-us/articles/25984184674841-How-to-Generate-the-Employee-Goals-and-OKRs-Report)

## Release gates

1. Prove employee and manager access with synthetic or nominated test accounts and real email delivery before enabling invitation campaigns.
2. Complete a two-person timesheet test from entry through manager approval, then reconcile the approved totals against the project report.
3. Complete a goal review and a formal appraisal from draft to final publication. Verify role revocation, reassignment, and protected answers.
4. Verify saved report schedules are executed by a supervised worker. Test export expiry and access revocation.
5. Apply the database migrations and run a rollback rehearsal before deploying these changes to peoplenexa.in.
