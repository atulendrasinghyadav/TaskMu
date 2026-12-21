# TaskMu - Technical Requirements Document

**Status:** Implementation specification  
**Date:** 2026-12-22  
**Related document:** [Product Requirements Document](PRD.md)  
**Architecture:** Angular SPA + ASP.NET Core controller-based REST API + cloud SQL database

## 1. Purpose and scope

This document defines how to implement TaskMu's authentication and four product features: task lists, persistent task timers, time-based microtask conversion, and dashboard reporting.

The PRD remains the source for product behavior and acceptance criteria. This TRD replaces its Razor-view architecture, view models, MVC form routes, and post/redirect/get workflow with Angular pages, API DTOs, and JSON requests. SQL Server compatibility and ASP.NET Core Identity remain the selected foundations. Section 10 defines the explicit timing limitation of a deployment that sleeps to stay within free allowances.

## 2. Selected technology stack

| Area | Selection | Reason |
| --- | --- | --- |
| Frontend | Angular, TypeScript, standalone components, Angular Router | Structured feature modules, forms, routing, and dependency injection. |
| UI | Angular Material and responsive CSS | Consistent controls with accessible interaction patterns. |
| Backend | ASP.NET Core 10 on .NET 10 LTS | Supported long-term baseline for a new backend. |
| API | Controller-based REST API over HTTPS, JSON | Fits the requested MVC organization and conventional CRUD workflows. |
| Persistence | Entity Framework Core 10 with SQL Server provider | Relational mapping, migrations, transactions, and optimistic concurrency. |
| Cloud database | Azure SQL Database free tier | Managed SQL Server-compatible storage with a recurring free allowance. |
| Authentication | ASP.NET Core Identity with secure session cookies | Suitable for a first-party browser application served from one origin. |
| API contract | OpenAPI with a generated TypeScript client | Keeps Angular request/response types aligned with backend DTOs. |
| Frontend state | Signals for local/application state; RxJS for HTTP orchestration | Sufficient for the MVP without an additional global state framework. |
| Tests | xUnit, ASP.NET integration tests, real SQL Server test database, Playwright | Covers business rules, persistence behavior, and complete browser journeys. |

.NET 10 is an LTS release; use its latest supported patch and matching EF Core packages. Pin the SDK in `global.json`. [Microsoft support policy](https://dotnet.microsoft.com/en-us/platform/support/policy/dotnet-core)

Select a supported stable Angular release when scaffolding and use its documented compatible Node.js, TypeScript, and RxJS versions. Keep Angular core, CLI, and Material majors aligned and commit the package lockfile. [Angular release policy](https://angular.dev/reference/releases), [Angular version compatibility](https://angular.dev/reference/versions)

### API selection rationale

Use `[ApiController]` classes deriving from `ControllerBase`, grouped by feature. ASP.NET Core supports both controllers and Minimal APIs; controllers are selected here because the requested application already has clear MVC-style feature boundaries. Controllers validate and dispatch requests; application services own business logic. [ASP.NET Core Web API documentation](https://learn.microsoft.com/en-us/aspnet/core/web-api/?view=aspnetcore-10.0)

Angular communicates through `HttpClient` using relative `/api/v1/...` URLs. EF Core connects the API to SQL; Angular never connects to the database. REST is sufficient for the MVP. WebSockets, SignalR, GraphQL, and a separate database HTTP API are unnecessary for the initial scope.

## 3. Free cloud SQL recommendation

### Primary choice: Azure SQL Database free tier

The published allowance is **100,000 vCore-seconds of compute, 32 GB of data, and 32 GB of backup storage per database per month**, with up to 10 free-tier databases per subscription. An eligible Azure subscription is required; the free tier has no SLA. Configure the option to **pause at the monthly free limit**, rather than allow paid overages. Application hosting and other supporting resources can incur separate charges. Verify eligibility, regional availability, and the selected offer before provisioning. [Azure SQL free-tier documentation](https://learn.microsoft.com/en-us/azure/azure-sql/database/free-tier?view=azuresql)

This is the preferred choice because it preserves the PRD's SQL Server assumption and uses EF Core's SQL Server provider. It is appropriate for learning, development, and an intermittently used MVP; the design must not assume uninterrupted free capacity.

### Alternative: Neon Free with PostgreSQL

If obtaining an Azure subscription is inconvenient, Neon offers a SQL-based PostgreSQL alternative. Its published Free plan currently lists no required credit card, 100 CU-hours per project monthly, 1 GB storage per project, and 5 GB egress per project. [Neon pricing](https://neon.com/pricing)

Choosing Neon requires replacing the EF SQL Server provider with a compatible Npgsql provider, using PostgreSQL migrations and types, and replacing SQL Server `rowversion` and filtered-index definitions with PostgreSQL-compatible equivalents. Do this before implementation, not by changing a connection string after release. The remainder of this TRD targets Azure SQL only.

### Cost controls

- Treat the database free allowance separately from API hosting, email delivery, domains, logs, and backup exports.
- Disable paid database overages for the initial deployment and monitor remaining compute and storage.
- Avoid permanent database monitoring connections, frequent database health probes, and per-second timer writes.
- Quota exhaustion must produce a friendly temporary-unavailability response; it must never cause the UI to claim an unsaved action succeeded.
- The PRD's performance targets apply to warm services on a measured reference deployment. Measure cold-start and database-resume latency separately.
- Recheck provider terms at provisioning; this document is not a guarantee of a permanently zero-cost production service.

## 4. Architecture and MVC interpretation

```mermaid
flowchart LR
    Browser[Angular application] -->|HTTPS JSON and cookie| API[ASP.NET Core API controllers]
    API --> Services[Application services]
    Services --> EF[EF Core DbContext]
    EF --> SQL[(Azure SQL Database)]
    Services --> Email[Email delivery provider]
    Worker[Timer reconciliation worker] --> Services
```

MVC responsibilities are preserved through domain models, backend controllers, and Angular components/templates as the presentation layer. This is a client/server application rather than traditional server-rendered MVC; do not create Razor views for application screens.

Use a modular monolith: one API deployment and one database. Build Angular into static files served by the ASP.NET application for the initial deployment. This provides one browser origin, simplifies secure cookies, and avoids production CORS configuration.

### Solution layout

```text
TaskMu.sln
src/
  TaskMu.Api/              # Controllers, middleware, DI, configuration, static hosting
  TaskMu.Application/      # Use cases, DTOs, validators, service interfaces
  TaskMu.Domain/           # Entities, enums, business invariants
  TaskMu.Infrastructure/   # EF Core, Identity, migrations, email, timer worker
  taskmu-web/              # Angular workspace
    src/app/
      core/               # Session, HTTP interceptors, route guards
      shared/             # Reusable presentation components
      features/
        account/
        lists/
        tasks/
        timer/
        dashboard/
tests/
  TaskMu.UnitTests/
  TaskMu.IntegrationTests/
  TaskMu.E2E/
Documents/
```

Domain has no dependency on the API or infrastructure. Application depends on Domain and defines infrastructure interfaces. Infrastructure implements those interfaces. API wires dependencies and hosts endpoints. Use a scoped DbContext; never share it between requests or concurrent worker operations.

## 5. Authentication and security design

### Account lifecycle

1. Register through Identity using normalized unique email addresses, display name, and a password.
2. Send an expiring email-confirmation link; require confirmation before login.
3. Login issues an encrypted/protected Identity cookie. `GET /auth/me` restores Angular's session state after reload.
4. Provide resend confirmation, forgot password, reset password, change password, profile update, and logout.
5. Password reset changes the security stamp. Validate it on protected requests so previously issued sessions are rejected without a long validation delay.

Use built-in Identity password hashing and token providers. Configure a minimum 12-character password, permit passphrases, and cap password input at a documented reasonable limit such as 128 characters. Use generic recovery responses, per-account login lockout, and per-IP endpoint rate limits. Initial lockout policy: five failed attempts followed by a 15-minute lockout; tune using operational data.

### Cookies and CSRF

- Authentication cookie: `__Host-TaskMu.Auth`, `Secure`, `HttpOnly`, `Path=/`, no Domain attribute, `SameSite=Lax`.
- Default session lifetime: eight hours; remember-me lifetime: 14 days. Disable sliding renewal initially for predictable expiry.
- No authentication credentials in localStorage or sessionStorage.
- Expose `GET /api/v1/auth/csrf` to generate an ASP.NET antiforgery request token. Supply it through a readable `XSRF-TOKEN` cookie and configure Angular to send `X-XSRF-TOKEN` on unsafe same-origin requests.
- Keep the separate ASP.NET antiforgery validation cookie HttpOnly and Secure. The readable XSRF cookie is not an authentication credential.
- Validate antiforgery tokens on POST, PUT, PATCH, and DELETE, including login and registration. Refresh the request token after login/logout because the authenticated identity changes.
- API authorization failures return JSON `401` or `403`, never a login HTML response. Angular handles navigation to login.

For local development, proxy `/api` from the Angular development server to the HTTPS API and keep relative request URLs. If deployment later uses separate origins, explicitly configure exact CORS origins, credentials, cookie behavior, and CSRF transport; wildcard credentialed CORS is prohibited.

### Authorization and operational security

- Derive user ID from authenticated claims. Do not accept ownership fields in input DTOs.
- Apply authorization globally, with explicit anonymous account endpoints.
- Scope queries by user ID and return `404` for records belonging to another user.
- Angular route guards only improve navigation; backend authorization remains mandatory.
- Use DTO allowlists, parameterized EF queries, plain-text descriptions, and default HTML escaping.
- Persist ASP.NET Data Protection keys securely outside ephemeral container storage and share them between replicas. Protect the key store with platform access controls and encryption at rest.
- Use managed identity for Azure SQL when supported by the host; otherwise use a least-privileged database credential stored in server secrets. Use a separate migration identity with schema permissions.
- Require encrypted SQL connections with certificate validation. Restrict database network access to required hosts.

## 6. Database schema

Use GUID primary keys (`uniqueidentifier`), UTC `datetime2(7)` timestamps, `date` for due dates, and Unicode bounded strings. Interpret database UTC values explicitly as UTC during serialization. Represent state enums as constrained small integers with stable documented values. All mutable list/task/session entities carry a SQL Server `rowversion` token.

| Table | Required fields and purpose |
| --- | --- |
| Identity tables | Standard Identity users, claims, logins, tokens, and roles as needed; no application role system in the MVP. Extend users with DisplayName, TimeZoneId, CreatedAtUtc. |
| TaskLists | Id, UserId, Name(100), Description(5000), IsArchived, CreatedAtUtc, UpdatedAtUtc, RowVersion. |
| WorkTasks | Id, UserId, ListId, ParentTaskId nullable, Title(200), Description(5000), Status, Priority, DueDate nullable, EstimatedMinutes nullable, SortOrder, CreatedAtUtc, UpdatedAtUtc, CompletedAtUtc nullable, DeletedAtUtc nullable, RowVersion. |
| TimerSessions | Id, UserId, TaskId, ListIdAtStart, Mode, PlannedDurationMs nullable, State, IsUnfinished, StartedAtUtc, EndedAtUtc nullable, ClosedActiveDurationMs, ExpiresAtUtc nullable, StopReason nullable, Notes(2000), RowVersion. |
| TimerIntervals | Id, SessionId, UserId, StartedAtUtc, EndedAtUtc nullable. Each row represents one uninterrupted active span. |
| IdempotencyRequests | UserId, Key, Method, Route, RequestFingerprint, ResponseStatus, ResponseBody, CreatedAtUtc, ExpiresAtUtc; unique UserId + Key. |
| EmailOutbox | Id, UserId, MessageType, protected payload, CreatedAtUtc, NextAttemptAtUtc, AttemptCount, SentAtUtc nullable, provider message ID nullable. |

Duration fields use `bigint` milliseconds. ClosedActiveDurationMs is a maintained aggregate of closed intervals, not browser-supplied data. Open intervals contribute elapsed time at query time. Keep parent estimates within the PRD's 60,000-minute cap after conversion and subsequent child edits.

### Integrity and indexes

- Use ownership-aware composite foreign keys or equivalent transactionally enforced checks for list/task/parent/session relationships. A child must share its parent's user and list.
- Restrict hard deletion of referenced tasks and lists; preserve timer history after task soft deletion.
- Enforce one unfinished session per user with a unique filtered index on UserId where IsUnfinished = 1. A CHECK constraint must keep IsUnfinished consistent with Running/Paused versus Stopped.
- Enforce one open interval per session with a unique filtered index on SessionId where EndedAtUtc IS NULL.
- CHECK constraints enforce positive estimates, valid enums, nonnegative durations, end >= start, and countdown planned duration of 1-240 minutes.
- Index WorkTasks by UserId/ListId/DeletedAtUtc/Status, UserId/DueDate, and ParentTaskId/SortOrder.
- Index TimerSessions by UserId/StartedAtUtc, TaskId, ListIdAtStart, and State/ExpiresAtUtc; index TimerIntervals by SessionId/StartedAtUtc.
- Enforce one child level and cross-row state invariants in application transactions. Database indexes remain the final safeguard for timer uniqueness.
- Search is case-insensitive, parameterized, and paginated; begin with SQL text matching and evaluate full-text search only if measured usage requires it.

## 7. API contract

Base path: `/api/v1`. JSON uses camelCase, ISO 8601 UTC timestamps, date-only `YYYY-MM-DD` due dates, and stable string enum values. List endpoints accept page/pageSize, with default 20 and maximum 100. Allowlist sort fields and use ID as a stable secondary sort key.

### Endpoints

| Method | Route after `/api/v1` | Behavior |
| --- | --- | --- |
| GET | `/auth/csrf` | Initialize antiforgery protection. |
| POST | `/auth/register`, `/auth/confirm-email`, `/auth/resend-confirmation` | Register and confirm accounts. |
| POST | `/auth/login`, `/auth/logout` | Create or clear login session. |
| POST | `/auth/forgot-password`, `/auth/reset-password`, `/auth/change-password` | Account recovery and password changes. |
| GET / PUT | `/auth/me` | Read/update display name and time zone; password changes use their own route. |
| GET / POST | `/lists` | List or create owned lists. |
| GET / PUT | `/lists/{id}` | Read/update an owned list. |
| POST | `/lists/{id}/archive`, `/lists/{id}/restore` | Change archive state. |
| GET / POST | `/tasks` | Search/filter/page owned tasks or create one. |
| GET / PUT / DELETE | `/tasks/{id}` | Read, update, or soft-delete. |
| POST | `/tasks/{id}/status`, `/tasks/{id}/move` | Apply status or move with child/parent consistency. |
| POST | `/tasks/{id}/microtasks/preview` | Validate and return proposed steps without persistence. |
| POST | `/tasks/{id}/microtasks` | Atomically confirm conversion. |
| PUT | `/tasks/{id}/microtasks/order` | Reorder the parent's children. |
| GET | `/timer/current` | Return effective unfinished timer state or null. |
| POST | `/timer/sessions` | Start a count-up or countdown session. |
| POST | `/timer/sessions/{id}/pause`, `/resume`, `/stop` | Perform a guarded timer transition; suffixes share the same session prefix. |
| GET | `/timer/sessions`, `/timer/sessions/{id}` | Paginated history or session detail. |
| GET | `/dashboard` | Current counts, period summaries, and daily buckets; supports from/to/listId. |

Return `201` with Location for created resources, `200` for successful reads/updates, and `204` for successful operations with no body. Use `400` for validation, `401` unauthenticated, `403` forbidden account actions, `404` inaccessible records, `409` state/concurrency conflicts, `429` rate limits, and `503` temporary dependencies unavailable.

Use Problem Details for failures, extended with a stable `code`, `traceId`, and field `errors` where applicable. Do not return SQL exceptions or stack traces. Pagination returns `{ items, page, pageSize, totalCount }`.

### Concurrency and idempotency

- Return rowversion as an opaque base64 `version`. Existing-resource mutation DTOs must supply `expectedVersion`; DELETE supplies it as a query value. Missing required versions return `400`; stale versions return `409` and trigger refetch.
- Start, timer transitions, and conversion confirmation require an `Idempotency-Key` UUID. Store the original request fingerprint and outcome in the same transaction as the mutation.
- A retry with the same key and same payload returns the original result; key reuse for different input returns `409`. Retain keys for at least 24 hours and remove expired entries in bounded batches.
- Check idempotency before rejecting an expected-version mismatch on a replay. Client retries preserve the original key.
- Perform all timer mutations for a user under a database transaction with serialization for that user's timer aggregate; unique indexes provide an additional safeguard. Use a consistent lock order for parent, child, session, and interval operations to reduce deadlocks.
- Retry transient database failures only through an execution strategy that safely retries the complete transaction. Do not automatically replay arbitrary non-idempotent HTTP writes.

### Example timer exchange

`POST /api/v1/timer/sessions` with an Idempotency-Key and antiforgery header:

```json
{
  "taskId": "55ad675a-78bd-4d31-b235-9140c30dd7b9",
  "mode": "Countdown",
  "plannedMinutes": 25
}
```

The response includes `id`, `taskId`, `state`, `mode`, `version`, `serverNowUtc`, `closedActiveDurationMs`, `currentIntervalStartedAtUtc`, `expiresAtUtc`, and `plannedDurationMs`. The server supplies all authoritative timing values.

## 8. Angular implementation

Routes: `/login`, `/register`, `/confirm-email`, `/forgot-password`, `/reset-password`, `/dashboard`, `/lists`, `/lists/:id`, `/tasks/:id`, `/timer-history`, and `/profile`.

- Use lazy-loaded feature routes and reactive forms with the same field limits as the backend. Server validation is authoritative.
- Centralize HTTP configuration, Problem Details parsing, session expiry handling, and request correlation in interceptors/services.
- Generate API client types from OpenAPI in CI; do not expose EF entities as contracts.
- Use a root timer state service so navigation does not reset the display. Refetch on focus, reconnect, and successful timer transitions; poll every 60 seconds only while an unfinished timer is visible. Coordinate tabs where practical.
- Render timer ticks locally from server timestamps and a monotonic browser clock; ticks perform no database writes. Reconcile clock drift using the next server response.
- On a failed transition, show an unconfirmed-operation message and retrieve current state. Never infer a saved pause/stop solely from local display state.
- Invalidate relevant task/dashboard caches after mutations. Do not cache authenticated API responses in shared caches or service-worker offline caches.
- Show loading, empty, validation, conflict, and dependency-unavailable states. Keep the timer accessible from the application shell.
- Use keyboard-accessible controls and text/table alternatives for charts. Preserve the PRD's WCAG 2.2 AA target.

## 9. Feature service behavior

### Lists and tasks

TaskService owns CRUD, archive restrictions, soft deletion, status changes, and movement between lists. Reject operations on archived lists. Stop unfinished sessions before deleting/completing affected tasks or archiving their list. Moving a parent moves all children atomically; existing sessions retain ListIdAtStart. Parent-derived statuses cannot be directly edited.

### Microtask conversion

MicrotaskService computes `ceil(totalMinutes / targetMinutes)` proposed steps, using the remainder for the last step. Enforce the PRD's 5-120 minute target, 2-100 children, valid titles, positive estimates, and total estimate cap. Preview is stateless and writes nothing.

Confirmation revalidates ownership, version, no existing children, no unfinished direct session, and incomplete parent state. Save all children and the parent estimate in one transaction. Child edits/deletions update parent totals and status in the same transaction. Never delete the last active child independently. Retain historic direct parent time.

### Dashboard

DashboardService uses SQL projections/aggregations and no-tracking reads. It must not load an account's entire history into application memory. Limit one custom report request to 366 local calendar days and permit navigation to older periods.

- Current counts include actionable non-deleted leaf tasks in active lists; the date filter does not affect these counts.
- Completion count uses current CompletedAtUtc, as specified by the PRD.
- Convert local day boundaries to UTC using the saved IANA time zone. Compute each daily boundary separately for daylight-saving transitions.
- For interval `[start, end)`, contribution is `max(0, min(end, rangeEnd) - max(start, rangeStart))`. Substitute effective server-now/expiry for an open end.
- Sum sessions once; never add parent rollups to child totals. Include historical time for deleted/archived tasks and group by ListIdAtStart.
- Estimate-versus-actual uses lifetime task time and is explicitly labeled. Return `generatedAtUtc` with reports.

## 10. Timer state machine and recovery

| Operation | Allowed state | Atomic database effect |
| --- | --- | --- |
| Start | No unfinished session | Create Running session and open interval; change Todo task to InProgress and update parent status. |
| Pause | Running | Close interval, add its duration, set Paused, clear ExpiresAtUtc. |
| Resume | Paused | Open interval, set Running, derive countdown expiry from remaining active duration. |
| Stop | Running or Paused | Close any open interval, set Stopped, clear IsUnfinished, record end/reason/notes. |
| Expire | Running countdown at expiry | Close interval exactly at expiry, finalize planned duration, set Stopped with CountdownElapsed reason. |

Before every mutation, reconcile a countdown that has already expired. Pausing or stopping after expiry must never add excess active time. For countdowns, `expiresAtUtc = intervalStartUtc + (plannedDurationMs - closedActiveDurationMs)`. Count-up sessions have no expiry and continue across browser closure and logout until explicitly stopped.

Use an injectable `TimeProvider` and synchronized server clocks. Serialize state transitions in SQL transactions, close each interval once, and update aggregates atomically. Two competing requests must never produce overlapping active intervals.

### Background processing and the free-tier tradeoff

Persist deadlines in SQL. A hosted reconciliation worker scans at startup and processes due countdowns while the API host is awake. It can schedule the next known deadline in memory, but the database remains sufficient to reconstruct all pending work after a crash. In a multi-instance deployment, claim/update work transactionally and tolerate duplicate attempts.

Do not run continuous short-interval database scans on the free deployment. Reconcile during relevant authenticated requests, at startup, and at known deadlines while awake. Read responses may calculate effective expired state without issuing a write; explicit commands and worker processing persist finalization.

**Free/sleeping deployment limitation:** If the API host sleeps or the database is unavailable, the expiry row update is delayed until service resumes. Recorded active time still ends at the original deadline. The browser may show a local expiry notification while open; there is no promise of a notification while it is closed. This qualifies the PRD's requirement for unattended persistence: eventual finalization is guaranteed after recovery, not a database write at the exact deadline.

If timely unattended finalization is required for production, run the reconciler on an always-available worker or durable scheduler and budget for its compute and database use. Do not claim that both uninterrupted background execution and a zero-cost deployment are guaranteed.

## 11. Email and background reliability

Use an `IEmailSender` abstraction with a configurable transactional email provider; use a local capture service in development. Provider credentials are backend secrets.

Commit registration/recovery intent to an outbox and send with bounded retries. Protect sensitive outbox payloads, never log tokens, and remove payloads after delivery or expiry. Ensure links remain valid when delivered; expired messages trigger a resend path. Duplicate deliveries must not create duplicate accounts or permit token reuse. Rate-limit recovery even when email delivery is unavailable.

## 12. Configuration and deployment

Required server settings include ConnectionStrings:TaskMu, public application base URL, email provider settings, cookie lifetimes, Data Protection key-store location, trusted proxy configuration, and reconciliation mode. Angular needs only a relative API base URL; it receives no database connection string or server secret.

### Local setup

1. Install the pinned .NET SDK and Angular-compatible Node.js version.
2. Use SQL Server Developer/Express or a local SQL Server container with the same migrations as Azure SQL.
3. Configure database/email settings through local secret storage and run EF migrations.
4. Run the ASP.NET API with HTTPS and Angular with a development API proxy.
5. Use dedicated development data; never share production credentials with tests.

### Cloud deployment

1. Provision an eligible Azure SQL free-tier database with pause-at-limit selected, narrow network access, and separate application/migration identities.
2. Build Angular production assets and copy them into the API's static hosting directory.
3. Deploy a container or ASP.NET-capable host supporting the selected .NET runtime and HTTPS. Hosting is a separate resource decision and is not covered by the database's free allowance.
4. Apply reviewed migrations as a deployment step using the migration identity. Do not run schema migrations concurrently from every replica.
5. Configure persistent protected Data Protection keys and the email provider.
6. Route `/api/*` to controllers; unknown API routes must return JSON 404. Apply the Angular index fallback only to frontend routes.
7. Enable compression, cache immutable frontend assets, and avoid long caching of index.html or authenticated API responses.
8. Run smoke tests for login, task creation, timer recovery, and dashboard calculations.

## 13. Logging, resilience, and operations

- Log structured events with trace IDs, status codes, elapsed request time, and failure categories. Exclude descriptions, passwords, tokens, connection strings, and email bodies.
- Expose a cheap liveness endpoint that does not query SQL. Use readiness checks with bounded frequency and backoff so they do not keep the free database awake indefinitely.
- Use short bounded dependency retries and return `503` with Retry-After when appropriate. Show a useful database-resuming/unavailable UI state.
- Monitor SQL compute/storage consumption, failed logins, failed timer transitions, pending outbox age, and overdue reconciliation work. Avoid unbounded logs.
- Define backup retention from the actual provider configuration and test restoring into a separate database before launch. Record achieved recovery times; do not assume restore targets inherit free-tier eligibility.
- Account for backup/export and restored-environment costs separately. Delete test resources through the deployment process when no longer needed.

## 14. Verification and delivery gates

| Area | Required verification |
| --- | --- |
| Identity | Registration, confirmation, expired/reused tokens, reset invalidation, logout, lockout, CSRF rejection, cookie flags, and session expiry. |
| Ownership | Another user's identifiers cannot read, update, move, convert, time, or report on their records. |
| Tasks | Validation, pagination, archive restrictions, soft deletion, optimistic concurrency, and parent status changes. |
| Timers | Pause exclusion, exact countdown expiry, duplicate requests, two-tab races, process restart, server sleep, and SQL unavailability. |
| Microtasks | Preview writes nothing; conversion is atomic; limits and edited totals are enforced; duplicate confirmation creates one child set. |
| Dashboard | Known data verifies leaf counts, parent rollups, historical lists, midnight, daylight-saving changes, and no duplicate duration. |
| API contract | OpenAPI generation and TypeScript client compilation pass; errors and pagination match documented shapes. |
| Browser | Full account-to-dashboard journey, keyboard interaction, responsive layouts, reload recovery, and reconnect behavior. |
| Performance | Measure PRD targets on a warm reference deployment and report cold starts separately; observe compute usage during load tests. |
| Operations | Migration, email delivery, persistent login keys across restart, backup restore, quota handling, and smoke tests. |

Use SQL Server for integration tests of filtered indexes, rowversion, and transactions; an in-memory EF provider is not sufficient evidence for these behaviors. CI must compile the API, build Angular, run relevant tests, and produce one deployable artifact. No infrastructure is provisioned by this document.

## 15. Implementation sequence

1. Scaffold solution, Angular app, OpenAPI contract, SQL migrations, and same-origin development proxy.
2. Implement Identity, antiforgery integration, email outbox, and ownership enforcement.
3. Implement task lists and tasks with concurrency handling.
4. Implement durable timer sessions, intervals, idempotency, and recovery.
5. Implement atomic microtask conversion and derived parent progress.
6. Implement dashboard queries, accessible charts/tables, and date filters.
7. Complete integration/end-to-end tests, cloud configuration, quota monitoring, and deployment documentation.

The implementation is ready when the PRD acceptance criteria pass with the architecture replacements and explicit sleeping-host timing qualification documented above.
