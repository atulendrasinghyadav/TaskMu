# TaskMu — Product Requirements Document

**Status:** Draft for implementation  
**Platform:** .NET web application using ASP.NET Core MVC  
**Primary user:** Individuals who want to plan tasks and track focused work  
**Release scope:** MVP  
**Date:** 2026-12-22

> **Architecture update:** The [Technical Requirements Document](TRD.md) specifies Angular with an ASP.NET Core controller-based REST API and Azure SQL Database. It supersedes this PRD's Razor-view implementation assumptions and documents timer finalization behavior for a sleeping/free-tier deployment. The product scope and four main features remain applicable.

## 1. Product overview

TaskMu helps users organize their work, track time spent on tasks, divide larger tasks into manageable time-based steps, and review their progress through a dashboard. The application must include a complete persistent backend and secure authentication. Its four main product features are:

1. Task lists and task management.
2. A timer associated with a task, with stored timer history.
3. Conversion of larger tasks into smaller, time-based microtasks.
4. A dashboard for progress and time tracking insights.

Authentication, authorization, validation, persistence, and operational support are foundational requirements shared by all four features.

## 2. Goals and success criteria

### Product goals

- Give users one place to manage personal task lists and daily work.
- Record actual working time against a specific task or microtask.
- Make larger tasks easier to start by dividing estimated work into smaller sessions.
- Show useful progress and time summaries using the user's own stored data.

### MVP completion criteria

- A user can register, verify their email, sign in, and recover account access.
- A signed-in user can create a list, add a task, break it into microtasks, track work, and see the resulting dashboard metrics.
- Task data and timer history survive page refreshes, logout, and application restarts.
- Users cannot access or modify another user's records through the UI or direct requests.
- Dashboard totals match stored task and timer records under the documented calculation rules.
- All release acceptance criteria in this document pass.

### Out of scope for MVP

- Team workspaces, shared lists, task assignments, and organizational roles.
- Native mobile applications and offline synchronization.
- Billing, calendar integrations, recurring tasks, and push notifications.
- AI-generated task decomposition. MVP conversion uses a deterministic time allocation process with user-editable steps.
- Manual time entry, editing recorded session durations, and automatic idle-time detection.

## 3. Assumptions and product decisions

- Use ASP.NET Core MVC with server-rendered Razor views and small JavaScript interactions for the timer and dashboard.
- Use a supported .NET LTS release selected at implementation kickoff.
- Use Entity Framework Core and SQL Server for relational persistence.
- Use ASP.NET Core Identity with cookie authentication for local accounts.
- Each user owns private task lists, tasks, microtasks, and timer records.
- Store timestamps in UTC and render them in the user's configured time zone. Capture the browser time zone during onboarding, with UTC as a fallback and a profile override.
- Support both count-up and countdown timers; all timers require an associated task or microtask.
- A microtask is a child task, with the same timing and status capabilities as a normal task. Allow only one level of nesting.

## 4. User journeys

### Plan work

The user signs in, creates a list such as “Website launch,” adds tasks with estimates and due dates, and filters the list to find upcoming work.

### Track focused work

The user opens a task, starts a timer, pauses for a break, resumes, and stops. The application stores the session and its active intervals. The user can inspect the session from the task details page.

### Break down a large task

The user opens a task estimated at 100 minutes and selects a 25-minute microtask size. The application previews four editable 25-minute steps. After confirmation, the steps become child tasks and can be completed and timed independently.

### Review progress

The user opens the dashboard to see task status, overdue work, focused time, daily activity, and estimates compared with actual time for a selected period.

## 5. Authentication and account requirements

| ID | Requirement |
| --- | --- |
| AUTH-01 | Allow registration with display name, email, password, and password confirmation. Enforce unique normalized email addresses. |
| AUTH-02 | Send a verification email and require email confirmation before sign-in. Provide a rate-limited resend flow. |
| AUTH-03 | Support sign-in, sign-out, and an optional persistent “Remember me” session. |
| AUTH-04 | Provide forgot-password and reset-password flows with expiring, single-use reset tokens. Return neutral responses that do not reveal whether an account exists. |
| AUTH-05 | Use Identity password hashing, a documented password policy, failed-login lockout, and rate limits on account endpoints. Never store plaintext passwords. |
| AUTH-06 | Protect authentication cookies with HttpOnly, Secure, and appropriate SameSite settings. Require HTTPS outside local development. |
| AUTH-07 | Require authentication for all task, timer, profile, and dashboard operations. Scope every data query and mutation to the authenticated user's identifier. |
| AUTH-08 | Allow users to update their display name, time zone, and password. Invalidate existing sessions after a password reset. |
| AUTH-09 | Redirect unauthenticated browser requests to sign-in; return an appropriate unauthorized response for asynchronous requests. Reject invalid return URLs. |

The backend must integrate with an email delivery provider for verification and password-reset messages. Development may use a local email capture service; production must use a configured provider.

## 6. Feature 1 — Task lists and task management

### Functional requirements

| ID | Requirement |
| --- | --- |
| TASK-01 | Create, view, rename, archive, and restore task lists. Each list has a required name and optional description. |
| TASK-02 | Create, view, edit, and soft-delete tasks within an owned list. |
| TASK-03 | Support a title, description, priority, status, optional due date, and optional estimated duration for every task. |
| TASK-04 | Support statuses `Todo`, `InProgress`, and `Completed`; priorities `Low`, `Medium`, and `High`. |
| TASK-05 | Search task titles and descriptions; filter by status, priority, due date, and list. Support sorting by creation date, due date, priority, and title. |
| TASK-06 | Display estimated time, recorded active time, microtask progress, and timer history on task details. |
| TASK-07 | Record created, updated, and completed timestamps. Clearing completion must clear the current completion timestamp. |
| TASK-08 | Require confirmation before soft-deleting a task or archiving a list. Soft-deleting a parent also soft-deletes its children. Preserve recorded timer history. |
| TASK-09 | Allow moving a top-level task between owned, active lists; move its children with it. A child cannot move independently to another list. |
| TASK-10 | Paginate task and history listings on the server. Default to 20 records and cap page size at 100. |

### Business rules

- List names: 1–100 characters; task titles: 1–200 characters; descriptions: at most 5,000 characters. Trim input and reject whitespace-only required fields.
- An estimate, when supplied, must be a positive whole number of minutes, capped at 60,000 minutes per task.
- A due date is a calendar date in the user's profile time zone. A task becomes overdue the following local day if incomplete.
- Completed tasks cannot start timers until reopened.
- Starting a timer changes a `Todo` task to `InProgress`; stopping a timer does not automatically complete it.
- Completing or deleting a task with an unfinished session requires the user to stop that session first. Apply the same rule to a parent with an unfinished child session and to list archiving.
- Archived lists and their tasks are read-only until restored and hidden from default working views.
- Soft-deleted tasks are hidden from working views. MVP has no permanent-delete or restore UI for tasks.

### Acceptance criteria

- **AC-TASK-01:** Creating a valid task persists it in the selected list and shows it after a refresh and a new sign-in.
- **AC-TASK-02:** Invalid fields show clear validation messages and do not create or partially update records.
- **AC-TASK-03:** Search, filters, sorting, and pagination return only the current user's matching records.
- **AC-TASK-04:** Soft-deleting a task removes it from working views without removing its historical timer contribution.
- **AC-TASK-05:** Requests using another user's task or list identifier return a consistent not-found response and make no changes.

## 7. Feature 2 — Task-associated timer and history

### Functional requirements

| ID | Requirement |
| --- | --- |
| TIMER-01 | Start a count-up timer or a countdown timer from an eligible task or microtask. Countdown requires a duration of 1–240 whole minutes. |
| TIMER-02 | Support start, pause, resume, and stop. Display the current task, elapsed active time, and countdown time remaining where relevant. |
| TIMER-03 | Permit at most one unfinished session per user, including paused sessions. A user must stop it before starting another. |
| TIMER-04 | Persist the session and every active interval on the server. Exclude paused time from actual working time. |
| TIMER-05 | Restore the active or paused session after refresh, navigation, sign-in, or reopening the browser. Closing a browser or signing out does not stop the timer. |
| TIMER-06 | Save task association, timer mode, planned duration where applicable, start/end times, state, stop reason, and active duration. Allow optional notes when stopping. |
| TIMER-07 | Provide paginated session history per task and across the user's account, with date and task filters. |
| TIMER-08 | Show a completion notification when a countdown expires. Persist completion even if no browser is open. |

### Timing and reliability rules

- The server is the source of truth. The browser animates the display from server state and must not submit an authoritative elapsed duration.
- Store `TimerSession` records with states `Running`, `Paused`, and `Stopped`. Store active intervals separately to support accurate pause/resume and date-range reporting.
- Starting or resuming opens an interval; pausing or stopping closes it using server UTC timestamps. A paused session can be stopped without opening another interval.
- A countdown ends when cumulative active time reaches its planned duration. Pauses extend its wall-clock completion time.
- A durable background process reconciles expired countdowns, including after restarts. Reads and mutations also reconcile overdue state. Set the effective end time to the calculated expiry time, never the later processing time.
- Count-up sessions continue until explicitly paused or stopped, including when the browser is closed. Explain this behavior in the UI and show an unfinished-session banner on return.
- Use database-backed concurrency protection for session transitions and the one-unfinished-session constraint. Duplicate start requests must not create duplicate sessions; retrying a completed transition must not duplicate intervals.
- Detect stale transitions from another tab and return a conflict response with the latest state. Synchronize visible state on page focus and periodically while a timer is displayed.
- Retain sub-minute precision in storage; round only for display. Stopping immediately may produce a zero-second session.
- If a timer operation fails, show that the operation was not confirmed and fetch authoritative state before offering a retry. Never imply that a failed request saved successfully.

### Acceptance criteria

- **AC-TIMER-01:** Starting a timer creates an owned session associated with the selected task; its state survives refresh and an application restart.
- **AC-TIMER-02:** A session with 10 active minutes, a 5-minute pause, and 7 more active minutes records 17 active minutes.
- **AC-TIMER-03:** Simultaneous start requests from two tabs result in at most one unfinished session.
- **AC-TIMER-04:** Repeated stop requests preserve one final session result without adding duration or intervals.
- **AC-TIMER-05:** A 25-minute countdown stopped by expiry records exactly 25 active minutes even if reconciliation runs later or the browser was closed.
- **AC-TIMER-06:** A session crossing local midnight contributes the correct interval portions to each day's dashboard totals.

## 8. Feature 3 — Time-based microtask conversion

### Functional requirements

| ID | Requirement |
| --- | --- |
| MICRO-01 | Offer “Break into microtasks” on an incomplete top-level task with no existing children. |
| MICRO-02 | Require a total estimate and a target microtask duration of 5–120 whole minutes. |
| MICRO-03 | Generate a preview of time-based steps using the total estimate and target duration. Each step has an editable title, description, and estimate. |
| MICRO-04 | Allow adding, removing, reordering, and editing proposed steps before saving. Require at least two steps, at most 100 steps, and positive whole-minute estimates. |
| MICRO-05 | Save the confirmed parent update and child tasks in one transaction. Canceling a preview must not change stored data. |
| MICRO-06 | Allow child tasks to be edited, reordered, completed, reopened, and timed independently after conversion. |
| MICRO-07 | Show completed-child count, total-child count, total estimated time, and aggregate actual time on the parent. |

### Conversion rules

- For a total estimate `E` and target duration `D`, generate `ceil(E / D)` steps; every step uses `D` minutes except the final step, which uses the remainder when nonzero.
- Example: 100 minutes at a 30-minute target produces estimates of 30, 30, 30, and 10 minutes.
- If generation would produce fewer than two or more than 100 steps, ask the user to adjust the estimate or target duration before continuing.
- Default titles are “Step 1: [parent title],” “Step 2: [parent title],” and so on, truncated to the title limit. Prompt users to describe the actual work; this feature does not infer meaningful subtasks from prose.
- Editing preview durations updates the displayed total. On confirmation, set the parent's estimate to the sum of its children and clearly show any change from its original estimate.
- Children inherit the parent's list, priority, and due date at creation. Subsequent child priority and due-date edits are independent.
- A parent with children is a container: new timers run on children only. Stop any unfinished direct parent timer before conversion; retain all earlier parent sessions.
- Parent actual time equals historical direct parent time plus child time. Dashboard totals count each session once and must not add parent rollups again.
- Parent status is derived from non-deleted children: all complete means `Completed`; otherwise any started or completed child, or prior parent work, means `InProgress`; otherwise `Todo`. Reopening a child reopens its completed parent.
- Parent completion cannot be changed manually while it has children. When the last child is completed, set the parent's completion timestamp; clear it if completion is reversed.
- Keep the parent estimate synchronized with active child estimates after edits or deletions. Prevent deletion of the last non-deleted child; the user may delete the parent instead.
- Do not allow recursive decomposition, repeated conversion of an existing parent, or conversion of a completed task. Conversion requests must be protected against concurrent duplicate submission.

### Acceptance criteria

- **AC-MICRO-01:** A 100-minute task with a 30-minute target previews four steps totaling exactly 100 minutes.
- **AC-MICRO-02:** Canceling conversion creates no child records; confirming creates all children and updates the parent atomically.
- **AC-MICRO-03:** Users can change proposed step titles and estimates, and the saved parent estimate matches the final sum.
- **AC-MICRO-04:** Completing every child completes the parent; reopening a child makes the parent incomplete.
- **AC-MICRO-05:** Previously recorded parent time remains visible after conversion and is counted exactly once in aggregate reports.

## 9. Feature 4 — Dashboard

### Functional requirements

| ID | Requirement |
| --- | --- |
| DASH-01 | Display current counts of total, todo, in-progress, completed, and overdue actionable tasks. |
| DASH-02 | Show active time for today, the current week, and a selected date range. |
| DASH-03 | Show a daily active-time chart and the number of tasks completed within the selected period. |
| DASH-04 | Show time spent by task and by list, plus estimated versus actual time for estimated tasks. |
| DASH-05 | Show upcoming tasks, overdue tasks, and the current unfinished timer with navigation to its task. |
| DASH-06 | Support today, current week, current month, and custom date ranges, plus an optional list filter. Default the reporting period to the current week, starting Monday. |
| DASH-07 | Provide useful empty states and links to create a list, add a task, or start work. |

### Metric definitions

- **Actionable tasks:** Non-deleted tasks in non-archived lists that have no non-deleted children. This includes microtasks and excludes their container parents, preventing duplicate task counts.
- **Current task counts:** A present-state snapshot of actionable tasks. The list filter applies; the reporting date range does not. Label these cards “Current tasks.”
- **Overdue count:** Current actionable tasks with a due date before the user's local today and a status other than `Completed`.
- **Completed in period:** Currently completed actionable tasks whose current `CompletedAtUtc` falls within the selected range. Reopening removes a task from this count; this is not a permanent completion-event ledger.
- **Active time:** Sum of interval overlap with the requested UTC boundaries, including the elapsed portion of running intervals up to server now or countdown expiry. Exclude pauses and avoid counting a session through both its task and parent rollup.
- **Date ranges:** Interpret selected dates in the user's time zone using inclusive start and exclusive next-day end, then convert boundaries to UTC. Handle daylight-saving transitions correctly.
- **Historical time:** Include retained sessions for archived or soft-deleted tasks, labeled accordingly. Attribute time to the list recorded when the session started, so later task moves do not rewrite list history.
- **Estimate versus actual:** Compare an actionable task's current estimate with its lifetime recorded time and label it “Lifetime.” Do not compare a full estimate with only one day's time. Show parent rollups separately on task details.

### Acceptance criteria

- **AC-DASH-01:** Every metric matches known seeded task and interval data, including paused sessions and tasks with microtasks.
- **AC-DASH-02:** Date and list filters update period metrics consistently while current-state cards remain clearly labeled.
- **AC-DASH-03:** Midnight and daylight-saving boundary cases allocate time correctly without losing or duplicating seconds.
- **AC-DASH-04:** A new account sees zero values and helpful actions rather than errors or misleading charts.

## 10. MVC architecture and backend design

### Application layers

| Component | Responsibility |
| --- | --- |
| Models and EF Core entities | Represent persistent users, lists, tasks, timer sessions, and intervals with database constraints. |
| View models | Define explicitly allowed input fields and presentation data; prevent binding directly to persistence entities. |
| Controllers | Handle authenticated requests, validate inputs, invoke application services, and return views or JSON results. |
| Razor views | Render task lists, task details, conversion previews, history, account flows, and dashboard pages. |
| Application services | Enforce ownership and business rules; coordinate task operations, conversion, timer transitions, and dashboard calculations. |
| Infrastructure | Provide EF Core persistence, Identity, email delivery, clock/time-zone handling, logging, and durable timer reconciliation. |

Keep business logic out of controllers and views. Services must independently enforce authorization and state transitions so background work and future interfaces cannot bypass the same rules. Use dependency injection and an injectable clock for deterministic timer testing.

### Suggested project structure

```text
TaskMu/
  Controllers/
  Models/
  Views/
  Services/
  Data/
    Configurations/
    Migrations/
  Infrastructure/
    Email/
    BackgroundJobs/
  wwwroot/
TaskMu.Tests/
```

### Minimum data model

| Entity | Key fields and relationships |
| --- | --- |
| ApplicationUser | Identity fields, display name, time zone, created timestamp. |
| TaskList | ID, user ID, name, description, archive flag, created/updated timestamps, concurrency token. |
| WorkTask | ID, user ID, list ID, nullable parent task ID, title, description, status, priority, due date, estimated minutes, sort order, created/updated/completed timestamps, deletion timestamp, concurrency token. |
| TimerSession | ID, user ID, task ID, list ID at start, mode, planned seconds, state, started/ended timestamps, final active duration, stop reason, optional notes, concurrency token. |
| TimerInterval | ID, session ID, started timestamp, nullable ended timestamp. An open interval exists only for a running session. |

Use `WorkTask` as the entity name to avoid confusion with .NET's asynchronous `Task` type. Foreign keys, transactional checks, and database constraints must prevent cross-user relationships, negative durations, invalid states, duplicate unfinished sessions, and multiple open intervals per session. Do not cascade-delete timer history when a task is soft-deleted. Treat intervals as the timing source of truth; any stored session duration is a transactionally maintained aggregate.

Add indexes for user/list task queries, parent-child lookups, due dates, session ownership/state, and interval timestamps. Use migrations for all schema changes.

### Primary application endpoints

These are MVC route responsibilities; a separate public REST API is not required for MVP.

| Area | Read operations | State-changing operations |
| --- | --- | --- |
| Account | Registration, login, recovery, profile forms | Register, confirm email, resend verification, login, logout, reset/change password, update profile |
| Lists | Index and details | Create, edit, archive, restore |
| Tasks | Index, details, edit form | Create, edit, move, change status, soft-delete |
| Microtasks | Conversion form | Preview, confirm conversion, reorder children |
| Timer | Current state and history | Start, pause, resume, stop |
| Dashboard | Summary and chart data | None |

Use GET only for reads and appropriate POST actions for mutations. All state-changing browser requests must carry anti-forgery tokens, including JavaScript requests. Use post/redirect/get for successful form submissions. Return field errors for invalid input, not-found for inaccessible records, and conflict responses for stale state.

## 11. UI and accessibility requirements

- Provide navigation to Dashboard, Task Lists, Timer History, and Profile, with a visible current-timer indicator.
- Support desktop and mobile browser layouts, including usable timer controls on small screens.
- Use clear labels, visible focus indicators, keyboard-operable controls, sufficient color contrast, and accessible validation messages; target WCAG 2.2 AA.
- Do not communicate task status or priority through color alone.
- Provide text summaries or tables for charts. Announce timer state changes accessibly without announcing every second.
- Distinguish loading, empty, failed, and successfully saved states. Preserve form input after validation failures.

## 12. Non-functional requirements

| Area | Requirement |
| --- | --- |
| Security | Enforce ownership on every request; prevent CSRF, overposting, and injection. Encode user content and render descriptions as plain text. Never log passwords, reset tokens, or authentication cookies. |
| Configuration | Keep connection strings and provider credentials outside source control. Use environment-specific configuration and a secret store in production. |
| Performance | Initial target: p95 backend response below 500 ms for common task and timer actions and below 1 second for dashboard reads, excluding email delivery, under 50 concurrent users with up to 10,000 tasks and 100,000 sessions per account. Validate against a documented reference deployment. |
| Consistency | Commit conversion and timer transitions atomically. Handle concurrent updates explicitly; do not silently overwrite newer task edits. |
| Reliability | Database state must recover timers after restarts. Timer reconciliation must be safe across multiple application instances and retries. |
| Observability | Capture structured errors, request correlation IDs, request latency, database failures, email failures, and timer reconciliation failures. Avoid logging task descriptions or session notes by default. |
| Operations | Supply health checks, deployment configuration, database migration instructions, scheduled backups, and a tested restoration procedure before production launch. |
| Time handling | Use UTC storage, a consistent server clock, validated time-zone identifiers, and timezone-aware reporting. |

## 13. Testing and release acceptance

Required verification includes:

- Unit tests for decomposition, parent status rollups, countdown expiry, pause exclusion, and date-range interval calculations using an injected clock.
- Integration tests against the chosen relational database for ownership isolation, constraints, transactions, soft deletion, and simultaneous timer requests.
- Authentication tests for confirmation, login, logout, lockout, password reset, protected routes, and rejected anti-forgery requests.
- End-to-end tests for the full journey: register → verify email → create list → create task → convert → time a child → complete children → inspect dashboard.
- Recovery tests for closed browsers, server restarts, delayed countdown reconciliation, retries, and stale requests from multiple tabs.
- Dashboard checks against known data, including task moves, archived lists, soft-deleted tasks, midnight, and daylight-saving transitions.
- Responsive layout, keyboard navigation, validation behavior, and a load test against the stated performance targets.

Release requires all acceptance criteria to pass, no unresolved critical authorization or data-loss defects, working production email configuration, applied migrations, and verified backup recovery.

## 14. Delivery milestones

| Milestone | Deliverables | Exit condition |
| --- | --- | --- |
| 1 — Foundation | MVC solution, EF Core schema, Identity, verification/recovery email, authorization, application shell | Users can securely register, verify, sign in, and access isolated records. |
| 2 — Task management | Lists, tasks, statuses, search, filters, pagination, archive/soft-delete behavior | Task acceptance criteria pass. |
| 3 — Timer | Persistent sessions and intervals, transitions, countdown reconciliation, history | Timer acceptance and concurrency/recovery tests pass. |
| 4 — Microtasks | Conversion preview, atomic save, editable children, derived parent progress | Microtask acceptance criteria pass. |
| 5 — Dashboard and release | Aggregations, charts, accessibility, load checks, operational documentation | Dashboard criteria and release checklist pass. |

## 15. Implementation deliverables

- ASP.NET Core MVC application with all four features and account flows.
- EF Core entities, relationship configuration, database constraints, and migrations.
- Persistent backend services for authorization, tasks, conversion, timers, and dashboard queries.
- Email integration and durable countdown reconciliation.
- Automated tests and a repeatable local development setup.
- README documenting configuration, setup, migrations, execution, testing, and deployment.
- Production operations notes for secrets, health checks, logs, email failures, backups, and restoration.
