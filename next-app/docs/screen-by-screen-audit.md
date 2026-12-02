# People Nexa screen-by-screen audit

The initial inventory covered 54 Next.js page routes and the custom workspace error screen. The first implementation pass adds the workspace picker. The audit includes home redirects, public careers screens and protected record screens. Five server routes are listed separately. A rendered page covers entry and layout. Testing a submission, notification, download or role transition requires its own fixture.

The paths below use `W` for `/w/[workspaceSlug]`. Source notes refer to `src/app` page files unless a shared module is named. P0 items block a core workflow or can mislead users about availability or access. P1 items improve a repeated task, its completion feedback or its recovery. P2 items improve navigation and scale.

## Implemented in the first workflow pass

| Area | What changed |
| --- | --- |
| Employee and manager access | Administrators can start an invitation from an employee record. New invitations default to Employee and the administrator can select Manager explicitly. Organization settings show whether identity email is configured. Invitation history shows delivery status, expiry, replacement and revocation. |
| Sign-in and navigation | Employees land on **My work** and managers with scoped directory access land on **Team overview**. Safe workspace links and their filters survive sign-in and mandatory password changes. A user with multiple memberships can choose or switch workspaces. Unavailable pages link back to an authorized workspace. |
| Timesheets | Start the current week directly, enter hours and minutes, see daily and weekly totals, and edit entries in place. A return reason appears on the employee’s sheet. The manager can approve or return a submission and resume the same filtered review queue. Project setup supports archiving and restoring options for future entries. |
| Inbox | **Needs my review** and **Your tasks** have separate sections. Timesheets, leave and attendance link to scoped review queues. Decisions leave the reviewer in the queue with confirmation. |

The audit findings below remain the reference for the next screen-specific passes, including reporting, payroll, performance and recruitment. Verify identity email with the production provider before sending live invitations or password resets.

## Implemented in the second workflow pass

| Area | What changed |
| --- | --- |
| Goals and OKRs | My goals, Team goals and the existing Inbox review queue have separate views. Goals have an editable draft, withdrawal, return with a reason, check-in history and explicit closure or reopening. Planning periods and opt-in alignment to an approved reporting manager’s goal support shared planning. |
| Formal Performance | Employees, managers and HR open the work due for their role. Setup has a separate view. Independent answers stay private until HR publishes. HR can reassign a pending evaluator or cancel an incomplete review. Employees can acknowledge a published review. New cycles freeze relevant goal and OKR progress at launch. |
| Performance Pulse | Short check-ins have a clear audience and optional dated follow-up. Shared feedback supports acknowledgment. Managers and HR can record restricted feedback. A workspace schedule adds one task per employee and period to Inbox. Existing Pulse evaluations remain under **Quick reviews**. |
| Reports | Select a report template, filter and preview the data, and then run or schedule a CSV. Staff, goals, review progress and Pulse coverage use the current Reports and source-module scopes. Stored downloads are checked again before release. Scheduling shows when the continuous worker last checked in and highlights stale or failed checks. |
| Other audited screens | Public careers searches and pages all open jobs and confirms a submitted application. The audit log has actor, event and date filters with pagination. Leave types, employee allowances and holidays have separate views. Profile recovery explains how to get a missing profile linked. |

The second desktop and mobile scan covered 56 routes, 44 additional states and eight HTTP checks. It examined headings, form labels, horizontal overflow and browser errors. Workflow tests used synthetic records and covered access and decisions with separate employee, manager and administrator accounts.

- Goals tests covered draft withdrawal and revision, manager return and approval, increasing and decreasing key results, a dated outcome, reopening and legacy completion.
- Performance tests covered private responses, publication, acknowledgment, evaluator reassignment, cancellation and a frozen goal snapshot. Revoking Goals access removed the snapshot from the reviewer’s page.
- Pulse tests covered one check-in per scheduled period, shared and restricted feedback, acknowledgment and assigned follow-ups. The tests also verified that existing Quick reviews remain reachable.
- Reports tests ran immediate and scheduled exports, checked retries for duplicates, and denied old downloads after permission, reporting-line and Pulse visibility changes. Tests checked expiration, removal of stored CSV content, worker readiness states, and mobile report actions.
- Public careers, audit pagination, the three leave settings views, and unlinked profile recovery passed browser workflow tests.

## Browser verification

The production build ran locally against a disposable PostgreSQL-compatible test database. Admin, HR, manager and employee signed in with synthetic accounts. The browser opened all 54 route patterns, including populated record screens and valid invitation, reset and password-change screens. Each route was checked at 1440 px and 390 px. The sign-in, workspace and profile redirects reached the expected destinations. Each route had one visible page heading. The scan found no viewport-level horizontal overflow or visible form control missing an associated label at either width. These checks cover the rendered pages and do not certify every accessibility behavior.

After the first implementation pass, the production build and the scan passed again on 55 route patterns, 28 additional screen states and eight HTTP checks. The rendered views each had one main heading, labeled form controls and zero page-level horizontal overflow at 1440 px and 390 px. The scan recorded no browser page errors.

The local browser tests also exercised employee and manager invitations from the employee profile, existing-account continuation, failed delivery, replacement and revocation. They confirmed a fresh invitation and a password reset can be completed before JavaScript loads. The reset revoked the prior session. The production build passed the workspace chooser and switcher checks, safe sign-in links with filters, and a mandatory password change that returned the employee to the original page. The trials used a disposable database and a local test mailbox.

For timesheets, an employee logged 90 minutes, submitted the sheet, corrected it to 135 minutes after the manager returned it, and resubmitted it for approval. Tests checked scope, reason visibility, week-filter retention, project archive and restore, and mobile entry and review. For Inbox, the manager approved a two-day leave request and returned and approved a corrected attendance sheet. Counts and review pages excluded out-of-scope items.

An additional 28 views covered profile tabs, goal queues, native payroll, direct teams, invalid links, sign-in redirects and scope denial. Unavailable manager and employee actions returned the expected blocked state. The branded **Page unavailable** screen is used for some protected routes, while an unknown path or another workspace can show the framework's plain 404. Give both a clear way back to the signed-in user's own dashboard without disclosing protected records.

Eight HTTP checks covered health, integration method handling, current and expired report downloads, download ownership, both payroll CSV routes and manager denial for payroll. Eligible reports and both payroll CSVs downloaded in the test workspace. Expired, other-owner and out-of-scope downloads were denied. The audit used synthetic data and did not send production mail, exercise a live integration POST or check delivery by a deployed report worker.

| Observed screen | Where the user may hesitate | Change to make |
| --- | --- | --- |
| Attendance and Time Tracking | Attendance shows both **Clock in** and **Submit attendance**. Time Tracking separately asks users to start a weekly timesheet. | Distinguish presence from project hours in the navigation. Show the action appropriate to the current day or sheet state. |
| Inbox and manager timesheets | A review count is visible, but the next broad list does not isolate the item being counted. | Link the count to the same filtered query used to compute it, with an obvious way back after deciding. |
| Approve a timesheet | **Approve timesheet** and **Return for corrections** both look like primary actions. | Keep both choices clear, make **Return for corrections** secondary, and show the reason field when the user chooses it. |
| Leave policies | Add leave type, Save allowance and Add holiday compete on one setup screen. | Use separate sections or tabs for policies, balances and holidays. Put daily requests in a distinct view. |
| Reports | Save Report and Queue CSV serve different stages, and operational status sits below setup. | Offer a template and filter preview first, then a separate Run or Schedule step with status. |
| Performance and Pulse | Both lead with the same template form and planning panels. | Start from the work due now. Keep templates in setup and give a check-in a visibly shorter flow than an appraisal. |

## The daily workspace should start with the job to do

| Who | Entry point | Primary task | Feedback and next destination |
| --- | --- | --- | --- |
| New employee | Invitation email | Accept the invitation and set a password | Confirm access and land on **My work**, with today's shift, time entry and pending requests visible. |
| Existing employee | Sign in | Open today's tasks or log project time | Show the dated entry, saved duration, sheet status and next action. After submission, show who reviews it and where to find an update. |
| Line manager | **Inbox → Needs my review** | Open the first pending item for an employee in scope | Confirm approval or return. Preserve filters and return to the remaining queue. |
| Site or branch manager | **Team → [assigned site]** | Switch among authorized sites and open people, roster or approvals for the chosen site | Keep the site visible in every view and export. State why an action is unavailable when authority differs by module. |
| HR administrator | **Admin → Setup checklist** | Configure email, organization, roles and initial workflows, then invite staff | Tell the administrator which prerequisites passed, which failed and what to do next. Verify delivery before batch invitations. |
| Payroll administrator | **Payroll → Month** | Handle attendance exceptions, lock the month, generate or export the register | Label each stage, identify unpaid or unresolved exceptions, and direct the user to the next stage or archived run. |
| Hiring manager or recruiter | **Recruitment → Open vacancies** | Review candidates and move one to the next valid stage | Keep the person and role in view, show the latest activity, and return to the pipeline with filters intact. |
| Executive | **Reports → overview** | Pick a company or branch metric with authorized drill-down | Show the measured period, freshness, filters and permitted export without exposing private employee fields. |

These are proposed journeys. The current source behavior and gaps follow.

## Highest-impact changes

1. **P0. Make delivery and processing status visible.** Invitation and password reset depend on transactional mail. Report schedules require a worker. Show setup readiness in Admin and explain the exact blocked action there. Keep the public password reset response generic for all addresses. References in `modules/identity/delivery.ts`, `modules/identity/recovery.ts`, `prisma/report-worker.ts` and `deploy/compose.cutover.yaml`.
2. **P1. Route each Inbox card to the matching queue.** Goals and requests already have targeted review URLs. Timesheets, leave, attendance and some other cards open a broader page. Match each card count to the records the reviewer can act on and preserve the selected queue on return. Reference `modules/inbox.ts`.
3. **P1. Give attendance, schedules and project hours distinct jobs.** Use names such as **Clock & attendance**, **Timesheets**, and **Shift schedule**. Put the same short explanation and next step in each view. Timesheet entry should not require the employee to invent a project name, and reporting should identify the data source and date convention.
4. **P1. Keep setup behind context, with a link when blocked.** Separate operational screens from setup for projects, leave policies, request types, templates and integrators. Point qualified users to the setup screen from each empty state. For unauthorized users, offer a safe return destination that does not disclose another workspace or private record.
5. **P1. Distinguish Performance from Pulse and Surveys.** Use **Reviews** for formal cycles, **Check-ins** for recurring coaching and **Surveys** for aggregate feedback. Give each an Inbox destination and make visibility explicit. Performance and Pulse currently use the same structured evaluation screen with different names.
6. **P1. Align menus, search, pages and actions with the same grants.** Navigation describes some modules based on read access and others based on tenant-wide manage access. Test each role, especially a read-only or custom role, by navigating from its menu as well as direct URLs. Use `lib/workspace-navigation.ts` as the hub and retain server-side checks as the authority.

## Public access and account screens

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `/` | Sends visitors to sign in. | **P2.** Test first-visit and already-signed-in paths. Keep the approved destination when a user follows a protected link. |
| `/login` | Work email, password, recovery link and an authenticated redirect to the default workspace. Demo credentials are gated by a deployment flag. | **P1.** Give users with multiple memberships a workspace picker. Preserve the destination after login where safe. Verify the demo block is disabled in production. |
| `/forgot-password` | Sends an email request and provides a generic recovery response. | **P0.** Verify real delivery. Tell people how long to wait, how to retry and how to contact their operator if no email arrives. Keep all account-specific detail out of the response. |
| `/reset-password` | Valid links allow a password change. Unavailable links lead to a new request. | **P1.** Verify expired, used and repeated links. Confirm a successful reset has an obvious sign-in link or redirect and that old sessions are revoked. |
| `/change-password` | A required-password-change session opens password setup before workspace access. Other visits go to sign in. | **P1.** Include a clear exit and a next step if the required-change session expires. Verify a fresh sign-in can resume the flow. |
| `/invite` | New users create a password. Existing users may have to sign in or confirm their current password. Invalid links direct users to their administrator. | **P0.** Verify provider delivery, resend and revoke. Add a direct sign-in link and safe continuation so existing users can finish without reopening the original email manually. |
| `/jobs/[workspaceSlug]` | Public list of published vacancies with remaining openings. | **P1.** Page open positions and add role and location search. The current query caps published rows at 100 before removing filled roles, so older open jobs can be omitted. |
| `/jobs/[workspaceSlug]/[vacancyId]` | Public position details, application form and an **Application received** notice. | **P1.** Give successful applicants a clear completion view and return to open jobs while keeping public draft positions unavailable. Give expired listing links the same recovery destination. Test keyboard and mobile form completion. |

## Workspace and employee screens

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `W` | Authorized users are routed to Dashboard. | **P2.** Keep one consistent landing rule for invites, sign-in and workspace switching. |
| `W/home` | Scoped employee charts, quick links and the Inbox summary. | **P1.** Lead with one personal action or one review queue. Move workforce counts behind a manager or HR view and label the scope of every count. |
| `W/inbox` | Counts request, leave, attendance, timesheet, goal, onboarding, training and app work. | **P1.** Deep-link each actionable count. Include overdue reviews with consistent terminology. Keep scope aligned with what can be opened and approved. |
| `W/me` | Redirects to the user's visible employee profile. | **P1.** Give accounts without a linked profile a short explanation and a workspace return. Preserve the **My profile** label on the destination. |
| `W/people` | Searchable, paged directory of visible employees with branch/site, department and status filters. | **P2.** Keep last-used filters and unify the terms **location**, **branch** and **site**. Support returning to the same result position after reviewing a record. |
| `W/people/hierarchy` | Multi-level chart with group labels, direct-team view, manager editing and login state. | **P1.** Add an obvious way to choose the chart's top leader and resolve unassigned people. Explain reporting line, organizational assignment and access separately. A future vacant seat should be a position entry with no login. |
| `W/people/new` | Admin creates an employee record, with field validation and separately permitted private information. | **P1.** After save, offer an explicit **Invite employee** or **Skip for now** step where eligible. Identify what must be added before login or a manager assignment is possible. |
| `W/people/[employeeId]` | Overview, Employment and Contact tabs, conditional private details and permission-aware profile links. | **P1.** Put current login and manager status near the top for authorized administrators. Make the next action obvious without offering a private contact or access action to the wrong role. |
| `W/people/[employeeId]/edit` | Scoped editable form and save with return to the originating employee view. | **P1.** Clarify effects before a manager, status or email change. Distinguish contact email from the verified sign-in email and link to the correct access action. |
| Workspace error screen | Generic **Page unavailable** and a link to `/login`. | **P1.** Provide a safe **Back to dashboard** link for a known workspace session and **Sign in** for visitors. Avoid identifying a different tenant or a hidden record in the error. |

## Administrative and integration screens

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `W/admin/invitations` | Search and select eligible employees, choose an allowed role, send or manage invitations, and see delivery readiness. | **P0.** Test the actual outbound provider and show the delivery result. **P1.** Add status filters and access to records beyond the newest 100. Bring missing-email and suspended prerequisites into the flow. |
| `W/admin/organization` | Workspace details and reference lists for employee departments, locations and job titles, including values inherited from employee records. | **P1.** Give administrators a structured branch/site map. Explain whether editing a name is a display change or an access-scope change. |
| `W/admin/roles` | Role catalogue, membership assignments and visibility of built-in or imported roles. | **P1.** Separate **Roles** and **People with access**, add person search, and preview the scope and actions affected by a change. Label any role that is unavailable for a new assignment. |
| `W/admin/roles/new` | Creates a custom role from grant options the administrator can cover. | **P1.** Use presets with examples of which employees a role holder can see. Show the role summary and a direct route to assignment after saving. |
| `W/admin/roles/[roleId]/edit` | Updates an editable custom role when the current administrator covers its grants. | **P1.** Show a safe explanation for why a built-in role cannot open in the editor. Before changing an assigned role, preview the number of affected members and confirm how to check its effect. |
| `W/admin/audit` | Last 50 workspace events with action, actor and UTC time. | **P1.** Add date, actor and event filters and pagination. Keep the time zone explicit and link to the affected record only where the user may view it. |
| `W/integrations` | Creates signed webhook connections when configured, lists recent events and supports enabling, disabling and rotating the key. | **P1.** Separate setup from connection health. Show last successful event and actionable validation errors. Put key display or rotation behind a deliberate admin control and keep secrets out of routine screenshots or support exports. |

## Time, work, attendance and leave screens

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `W/time` | Start a Monday-based sheet and see the latest 100 scoped sheets. | **P1.** Split **My timesheets** and **Needs review**. Open an existing sheet for the selected week instead of asking the employee to create a duplicate. Add week and status filters and paging. |
| `W/time/[sheetId]` | Daily and weekly duration totals, edit on draft or returned sheets, submit, approve or return. | **P1.** After each action, show the new status and destination. Tell employees when a returned sheet needs action and send reviewers back to the filtered queue. Plan project-level approvals and correction history before adding more controls. |
| `W/time/projects` | Lists projects and allows administrators to create one. | **P1.** Add tasks, effective project access and archive controls. Explain which projects employees can select and retain historic names for past reports. |
| `W/attendance` | Clock in/out, weekly attendance submission, review, return, adjustments and reopening. | **P1.** Make **Clock in/out** the own-work entry point and put **Team review** behind a separate tab. Explain why a period is unavailable, and put a consistent local time zone on operational views. Add pagination for older sheets. |
| `W/attendance/history` | Paged legacy daily attendance summaries with period and person filters. | **P1.** Label this read-only archive and link to current attendance or a support channel. Distinguish no imported data from no matching days. |
| `W/roster` | Week and month shift views. Managers can save drafts, publish the week and cancel shifts. | **P1.** Show draft differences, a publish preview and the exact next destination for changes. Explain that monthly view is for browsing and publishing happens in weekly view. Show a warning when a period exceeds the 150-row limit. |
| `W/leave` | Employee balance and request submission, manager review and per-day decisions. | **P1.** Give employees **My leave** and reviewers **Needs review**. Lead empty states to an actionable date selection or policy setup. Add history filters and pagination beyond the most recent 80 requests. |
| `W/leave/calendar` | Approved leave and holiday records for a selected month. | **P2.** Keep calendar and request date selection together and show a legend for holidays and employee absences. Preserve the month when returning. |
| `W/leave/history` | Paged legacy leave balance history subject to the applicable access scope. | **P1.** Label imports by time period and distinguish historical balances from current entitlements. Link the current request and allowance paths. |
| `W/leave/policies` | Maintains leave types, annual allowances and holidays. | **P1.** Show setup in order and identify employees without an assigned allowance. Add effective-date previews before changes and explain holiday impact on new requests. |
| `W/requests` | Submit general or hiring requests. Reviewers can use the targeted queue, and authorized users can approve, reject, complete or withdraw as allowed. | **P1.** Keep **My requests** and **Needs review** visible, make the reader's next approval step explicit, and show a clear setup state when no request types exist. |
| `W/requests/types` | Creates types and configures approval routes. | **P1.** Show who approves each step and preview a sample employee's route before saving. Highlight missing supervisors or invalid approver assignments. |

## Hiring, development and performance screens

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `W/recruiting` | Vacancies and candidates, draft creation from templates or existing postings, and publish or close. | **P1.** Use **Vacancies** and **Candidates** tabs with stage, location and job filters. Open the pipeline at the selected vacancy and preserve that context after an action. |
| `W/recruiting/vacancies/[vacancyId]` | Edits a permitted draft vacancy and returns it to the publishing flow. | **P1.** Preview the external listing and show a publication checklist. Give a link to the management view if a draft was already published or closed. |
| `W/recruiting/templates` | Versions vacancy templates and uses them as a draft starting point. | **P2.** Add search and an obvious **Use template** action. Surface the current version and preview which fields will be copied. |
| `W/recruiting/applications/[applicationId]` | Candidate timeline, interview, offer, stage decision and hiring actions by eligibility. | **P1.** Give the recruiter one primary next-stage button and explain why a step is unavailable. Keep application details and personal contact information in the authorized recruitment view. |
| `W/onboarding` | Checklist templates, employee onboarding events and assigned task updates. | **P1.** Split **My tasks** from **Setup**. Show due dates, blockers and role ownership. Make template setup a linked prerequisite and retain the selected event after completing a task. |
| `W/learning` | Employee assignments and participation, plus admin course/session setup, assignment and publishing. | **P1.** Make **My learning** the employee landing and **Courses & sessions** the admin view. Show whether an assignment is upcoming, due or complete. |
| `W/goals` | Goal and OKR filters, paged review list and scoped create, review and update actions. | **P1.** Keep **My goals**, **Team goals** and **Needs my review** obvious. Separate the employee's status update from the manager's decision and provide a clear close or carry-forward step. |
| `W/performance` | Structured cycles, templates, open review forms and completed responses. | **P1.** Lead employees to **My evaluation** and managers to **Reviews due**. Show reassignment or escalation when a selected evaluator becomes ineligible. Keep cycle setup separate from evaluations. |
| `W/pulse` | A second review experience using the same review workspace with a distinct Pulse cycle type. | **P1.** Design **Check-ins** around quick updates, support needed and a visible follow-up. Keep formal ratings in **Reviews** and clarify how this differs from confidential or aggregate feedback. |
| `W/career` | Development plans, coach and goal assignment, progress and plan state. | **P1.** Separate personal plan progress from administration. Show the next due activity, assigned coach and what closes the plan. |
| `W/career/matrix` | Restricted, manually configured performance/potential matrix. | **P2.** Explain what ratings mean, when they were calibrated and who can read them. Keep matrix controls in the qualified administrator area. |

## Payroll, reporting and employee services

| Screen | What the source offers | What to improve |
| --- | --- | --- |
| `W/payroll` | Month selection and attendance review, lock, native payroll register and CSV export with version-aware actions. | **P1.** Expose the single next step for the selected month and group secondary controls under review or settings. Prepare an explicit pre-generation checklist and make it clear when evidence comes from imported attendance. |
| `W/payroll/history` | Scoped archive of legacy payroll runs and imported results. | **P1.** Give views distinct labels for archived, externally exported and native generated periods. Link a result back to the applicable month and status. |
| `W/reports` | Saves employee directory reports by department and employee status, queues CSV, schedules daily or weekly, and labels expired downloads. | **P0.** Show worker readiness and retry status. **P1.** Lead with approved report templates and previews that display scope, period and freshness. Preserve current export permissions on generation and download. |
| `W/surveys` | Draft/publish/close campaigns, named or anonymous participation and aggregate closed-survey results above a response threshold. | **P1.** Tell respondents who can see each answer or result before submission. Separate **Available surveys** from **Manage campaigns**, and explain suppressed results consistently. |
| `W/voice` | Confidential feedback with direct anonymous submission or a named draft path, and reviewer state changes. | **P1.** Provide unambiguous anonymous versus named options. For anonymous submission, acknowledge receipt and explain the available follow-up without exposing an author. |
| `W/discipline` | Restricted investigator, HR and employee views, including findings and acknowledgement or appeal. | **P1.** Separate **Cases assigned to me** from **Employee notices**. Clarify who receives each action, the appeal next step, and which private details are available to each role. |
| `W/apps` | Administrator creates and publishes forms. Employees submit or save drafts, and administrators review records. | **P1.** Separate **Available forms**, **My submissions** and **Build & approve**. Preview the published form and tell submitters whether one or more decisions follow. |

## Server routes reviewed as integrations or downloads

- `/api/health` is a readiness endpoint. Confirm it separately from browser screens.
- `/api/integrations/[connectionId]` receives signed integration traffic. Test valid, missing and disabled connections with isolated fixtures.
- `W/payroll/[month]/export` and `W/payroll/[month]/register` download payroll CSV files. Verify permissions also apply to these direct URLs.
- `W/reports/export/[jobId]` downloads a completed report. Verify owner, scope, expiry and failed states using an isolated, completed job.

## Browser verification checklist

Record role, route, fixture, action, expected destination and observed outcome. Retain screen evidence only from synthetic data. A 200 response alone does not verify form success, permission isolation, mobile readability or end-to-end delivery.

- Use a current workspace, a separate workspace, an administrator, an employee with work email, a direct manager, an unrelated manager and an employee without a mapped profile. A location manager fixture needs a site it owns and a second site it cannot see.
- Check employee profile tabs and hierarchy chart depths, organization reference lists, report stages and filters, payroll month and native mode, review queues, roster week/month, and the visible panels for employee versus admin.
- Use both a draft vacancy for the internal editor and a published vacancy with open positions for the public listing. Include an existing applicant, custom role, and timesheet with an editable entry.
- Test missing and expired credentials separately from a valid invite/reset token and a forced password-change session. Validate mail delivery with approved test recipients when the provider is configured.
- On mobile, verify reading order, input labels, touch actions, non-clipped tabs, data-table scrolling and that feedback appears near the action. Long-list, validation, loading and empty states require explicit checks beyond the landing screens.

Related plans include the [People workflow audit](people-workflow-audit.md) and [Goals, OKRs, Performance and Pulse audit](goals-and-performance-audit.md).
