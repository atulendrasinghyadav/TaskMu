# TaskMu database schema and SQL queries

**Database:** Azure SQL Database / SQL Server 2022 or later  
**Application:** Angular + ASP.NET Core API + EF Core + ASP.NET Core Identity  
**Requirements:** [PRD](PRD.md) and [TRD](TRD.md)  
**Date:** 2026-12-22

## 1. How to use this document

Sections 4-6 contain the complete table/index DDL in dependency order. Run those SQL blocks once against an **empty application database**, using a migration identity. They do not create the cloud resource or database. All objects use `dbo`. The `GO` separators are batch separators understood by SQL tools; do not send them as part of an EF `ExecuteSql` command.

For the application, express this same model in EF Core and deploy reviewed migrations. Do not manually create these tables and then apply an initial migration that creates them again. This is a reference schema, not an idempotent upgrade script. EF owns `__EFMigrationsHistory`; do not seed or manually maintain that table.

Sections 8-12 contain parameterized operation/query examples and transaction requirements. They are separate examples, not a script to append blindly to the DDL. Named `@Parameters` must be supplied by the API or declared by a test harness. Derive `@UserId` from authenticated claims, never from a client ownership field. No database credentials or raw SQL are exposed to Angular.

The schema distinguishes database-enforced rules from cross-row rules enforced by application transactions. A foreign key proves related rows belong together; it does not authorize a request.

## 2. Tables and requirement coverage

| Table | Purpose | Requirement |
| --- | --- | --- |
| AspNetUsers | Accounts, password hashes, confirmation, lockout, display name, time zone | AUTH-01 through AUTH-09 |
| AspNetRoles | Identity role compatibility; no product roles are required in MVP | Identity infrastructure |
| AspNetUserRoles | Identity user-role associations | Identity infrastructure |
| AspNetUserClaims | Identity user claims | Identity infrastructure |
| AspNetRoleClaims | Identity role claims | Identity infrastructure |
| AspNetUserLogins | Identity external-login associations; empty in local-account MVP | Identity infrastructure |
| AspNetUserTokens | Identity's provider token storage; not a timer/session table | Identity infrastructure |
| TaskLists | Private lists and archive state | TASK-01 |
| WorkTasks | Top-level tasks and microtasks, estimates, status, soft deletion | TASK-02 through TASK-10; MICRO-01 through MICRO-07 |
| TimerSessions | Task association, timer mode/state, aggregate duration, deadline | TIMER-01 through TIMER-08 |
| TimerIntervals | Individual uninterrupted working intervals, excluding pauses | TIMER-04; DASH-02 through DASH-04 |
| IdempotencyRequests | Replay protection for conversion and timer commands | TRD API reliability |
| EmailOutbox | Durable verification/recovery email delivery and retry leases | AUTH-02, AUTH-04; TRD email reliability |

There are **13 application/Identity tables**. The full conventional seven-table Identity model is included to support `IdentityDbContext<ApplicationUser, IdentityRole<Guid>, Guid>` without introducing a product permission system. Framework migration metadata is additional and managed by EF.

Do not add separate Microtasks, Dashboard, Passwords, PasswordResetTokens, or BrowserSessions tables for this design. Children are WorkTasks; dashboard metrics are queries; Identity handles password hashes and protected confirmation/reset tokens; login uses protected cookies. The cookie/Data Protection key store lives in the configured external persistent key store, as specified in the TRD. Built-in Identity email/reset tokens are not automatically saved in AspNetUserTokens. Use Identity APIs to generate, validate, and consume them.

### Relationships

```mermaid
erDiagram
    AspNetUsers ||--o{ TaskLists : owns
    AspNetUsers ||--o{ IdempotencyRequests : issues
    AspNetUsers ||--o{ EmailOutbox : receives
    TaskLists ||--o{ WorkTasks : contains
    WorkTasks o|--o{ WorkTasks : parent
    WorkTasks ||--o{ TimerSessions : timed
    TaskLists ||--o{ TimerSessions : list_at_start
    TimerSessions ||--o{ TimerIntervals : contains
    AspNetUsers ||--o{ AspNetUserClaims : claims
    AspNetUsers ||--o{ AspNetUserLogins : logins
    AspNetUsers ||--o{ AspNetUserTokens : tokens
    AspNetUsers ||--o{ AspNetUserRoles : membership
    AspNetRoles ||--o{ AspNetUserRoles : membership
    AspNetRoles ||--o{ AspNetRoleClaims : claims
```

## 3. Storage conventions and enums

- Account and business IDs use `uniqueidentifier`. Generate IDs in the API/Identity before inserts; there are no database GUID defaults. Claim IDs use integer identity columns.
- Identity uses `IdentityUser<Guid>` and `IdentityRole<Guid>`, with custom mappings matching this document. Call `base.OnModelCreating` before overrides. Set `options.Stores.SchemaVersion = IdentitySchemaVersions.Version2` and `options.Stores.MaxLengthForKeys = 128` consistently at runtime/design time, with explicit property-length overrides matching the DDL. Passkey features require an additional reviewed migration.
- Dates/timestamps: UTC `datetime2(7)` for events, `datetimeoffset(7)` for Identity's LockoutEnd, and `date` for calendar due dates. Validate IANA time-zone names in the application.
- Normalize timer event timestamps to whole milliseconds before persistence. Use one server-derived timestamp per transition and `DATEDIFF_BIG(MILLISECOND, ...)`; never trust browser durations.
- Durations are `bigint` milliseconds, estimates are `int` minutes. A countdown is 60,000-14,400,000 milliseconds in whole minutes at creation.
- SQL Server `nvarchar(n)` supports at most 4,000 UTF-16 code units. Descriptions therefore use `nvarchar(max)` with `DATALENGTH <= 10000` for the PRD's 5,000-unit limit. Treat all text limits consistently as UTF-16 units in API/UI validation; reject whitespace-only values there, including tabs/newlines. SQL checks below also reject empty/space-only titles.
- `rowversion` is an opaque concurrency token, not a timestamp. Encode it as base64 in API responses. Identity retains its normal ConcurrencyStamp/SecurityStamp semantics.
- All foreign keys use `NO ACTION`; no cascade deletes erase history. Hard account deletion is outside MVP and would require an explicit retention/deletion workflow.
- Set a case-insensitive application database collation during provisioning. Identity normalizes email/usernames through its normalizer; SQL uniqueness applies to those normalized fields.

| Column | Stable values |
| --- | --- |
| WorkTasks.Status | 0 = Todo; 1 = InProgress; 2 = Completed |
| WorkTasks.Priority | 0 = Low; 1 = Medium; 2 = High |
| TimerSessions.Mode | 0 = CountUp; 1 = Countdown |
| TimerSessions.State | 0 = Running; 1 = Paused; 2 = Stopped |
| TimerSessions.StopReason | NULL while unfinished; 0 = UserStopped; 1 = CountdownElapsed |
| EmailOutbox.MessageType | 0 = ConfirmEmail; 1 = ResetPassword |
| EmailOutbox.Status | 0 = Pending/retry/leased; 1 = Sent; 2 = Abandoned/expired |

## 4. Identity table creation queries

### 4.1 AspNetUsers

Email, normalized email, display name, and time zone are required customizations. Use the email as the username in the registration service. PasswordHash remains nullable for framework compatibility, but local registration must use `UserManager.CreateAsync(user, password)` and cannot create a usable passwordless account.

```sql
SET ANSI_NULLS ON;
SET QUOTED_IDENTIFIER ON;
SET ANSI_PADDING ON;
SET ANSI_WARNINGS ON;
SET ARITHABORT ON;
SET CONCAT_NULL_YIELDS_NULL ON;
SET NUMERIC_ROUNDABORT OFF;
GO

CREATE TABLE dbo.AspNetUsers
(
    Id uniqueidentifier NOT NULL,
    UserName nvarchar(256) NULL,
    NormalizedUserName nvarchar(256) NULL,
    Email nvarchar(256) NOT NULL,
    NormalizedEmail nvarchar(256) NOT NULL,
    EmailConfirmed bit NOT NULL CONSTRAINT DF_Users_EmailConfirmed DEFAULT (0),
    PasswordHash nvarchar(max) NULL,
    SecurityStamp nvarchar(max) NULL,
    ConcurrencyStamp nvarchar(max) NULL,
    PhoneNumber nvarchar(max) NULL,
    PhoneNumberConfirmed bit NOT NULL CONSTRAINT DF_Users_PhoneConfirmed DEFAULT (0),
    TwoFactorEnabled bit NOT NULL CONSTRAINT DF_Users_TwoFactor DEFAULT (0),
    LockoutEnd datetimeoffset(7) NULL,
    LockoutEnabled bit NOT NULL CONSTRAINT DF_Users_LockoutEnabled DEFAULT (1),
    AccessFailedCount int NOT NULL CONSTRAINT DF_Users_FailedCount DEFAULT (0),
    DisplayName nvarchar(100) NOT NULL,
    TimeZoneId nvarchar(100) NOT NULL CONSTRAINT DF_Users_TimeZone DEFAULT (N'UTC'),
    CreatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_Users_Created DEFAULT (SYSUTCDATETIME()),
    CONSTRAINT PK_AspNetUsers PRIMARY KEY (Id),
    CONSTRAINT CK_Users_Email CHECK (LEN(LTRIM(RTRIM(Email))) > 0),
    CONSTRAINT CK_Users_NormalizedEmail CHECK (LEN(LTRIM(RTRIM(NormalizedEmail))) > 0),
    CONSTRAINT CK_Users_DisplayName CHECK (LEN(LTRIM(RTRIM(DisplayName))) > 0),
    CONSTRAINT CK_Users_TimeZone CHECK (LEN(LTRIM(RTRIM(TimeZoneId))) > 0),
    CONSTRAINT CK_Users_FailedCount CHECK (AccessFailedCount >= 0)
);
CREATE UNIQUE INDEX UserNameIndex ON dbo.AspNetUsers(NormalizedUserName)
    WHERE NormalizedUserName IS NOT NULL;
CREATE UNIQUE INDEX EmailIndex ON dbo.AspNetUsers(NormalizedEmail);
GO
```

### 4.2 AspNetRoles

```sql
CREATE TABLE dbo.AspNetRoles
(
    Id uniqueidentifier NOT NULL,
    Name nvarchar(256) NULL,
    NormalizedName nvarchar(256) NULL,
    ConcurrencyStamp nvarchar(max) NULL,
    CONSTRAINT PK_AspNetRoles PRIMARY KEY (Id)
);
CREATE UNIQUE INDEX RoleNameIndex ON dbo.AspNetRoles(NormalizedName)
    WHERE NormalizedName IS NOT NULL;
GO
```

### 4.3 AspNetUserRoles

```sql
CREATE TABLE dbo.AspNetUserRoles
(
    UserId uniqueidentifier NOT NULL,
    RoleId uniqueidentifier NOT NULL,
    CONSTRAINT PK_AspNetUserRoles PRIMARY KEY (UserId, RoleId),
    CONSTRAINT FK_UserRoles_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT FK_UserRoles_Role FOREIGN KEY (RoleId) REFERENCES dbo.AspNetRoles(Id)
);
CREATE INDEX IX_UserRoles_RoleId ON dbo.AspNetUserRoles(RoleId);
GO
```

### 4.4 AspNetUserClaims

```sql
CREATE TABLE dbo.AspNetUserClaims
(
    Id int IDENTITY(1,1) NOT NULL,
    UserId uniqueidentifier NOT NULL,
    ClaimType nvarchar(max) NULL,
    ClaimValue nvarchar(max) NULL,
    CONSTRAINT PK_AspNetUserClaims PRIMARY KEY (Id),
    CONSTRAINT FK_UserClaims_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id)
);
CREATE INDEX IX_UserClaims_UserId ON dbo.AspNetUserClaims(UserId);
GO
```

### 4.5 AspNetRoleClaims

```sql
CREATE TABLE dbo.AspNetRoleClaims
(
    Id int IDENTITY(1,1) NOT NULL,
    RoleId uniqueidentifier NOT NULL,
    ClaimType nvarchar(max) NULL,
    ClaimValue nvarchar(max) NULL,
    CONSTRAINT PK_AspNetRoleClaims PRIMARY KEY (Id),
    CONSTRAINT FK_RoleClaims_Role FOREIGN KEY (RoleId) REFERENCES dbo.AspNetRoles(Id)
);
CREATE INDEX IX_RoleClaims_RoleId ON dbo.AspNetRoleClaims(RoleId);
GO
```

### 4.6 AspNetUserLogins

```sql
CREATE TABLE dbo.AspNetUserLogins
(
    LoginProvider nvarchar(128) NOT NULL,
    ProviderKey nvarchar(128) NOT NULL,
    ProviderDisplayName nvarchar(max) NULL,
    UserId uniqueidentifier NOT NULL,
    CONSTRAINT PK_AspNetUserLogins PRIMARY KEY (LoginProvider, ProviderKey),
    CONSTRAINT FK_UserLogins_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id)
);
CREATE INDEX IX_UserLogins_UserId ON dbo.AspNetUserLogins(UserId);
GO
```

### 4.7 AspNetUserTokens

```sql
CREATE TABLE dbo.AspNetUserTokens
(
    UserId uniqueidentifier NOT NULL,
    LoginProvider nvarchar(128) NOT NULL,
    Name nvarchar(128) NOT NULL,
    Value nvarchar(max) NULL,
    CONSTRAINT PK_AspNetUserTokens PRIMARY KEY (UserId, LoginProvider, Name),
    CONSTRAINT FK_UserTokens_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id)
);
GO
```

No raw SQL login/password-update query is provided: `UserManager` and `SignInManager` must perform password validation, hashing, confirmation, lockout, and security-stamp changes. Do not query PasswordHash into frontend DTOs. Configure unique-email validation in Identity as well as the database index. Confirming an already-confirmed account is an idempotent no-op; password reset invalidates prior reset tokens through Identity's security-stamp behavior.

## 5. Product table creation queries

### 5.1 TaskLists

List names need not be unique; users may have two lists with the same name. `IsArchived` hides a list from working views without erasing its tasks or history.

```sql
CREATE TABLE dbo.TaskLists
(
    Id uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    Name nvarchar(100) NOT NULL,
    Description nvarchar(max) NULL,
    IsArchived bit NOT NULL CONSTRAINT DF_Lists_Archived DEFAULT (0),
    CreatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_Lists_Created DEFAULT (SYSUTCDATETIME()),
    UpdatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_Lists_Updated DEFAULT (SYSUTCDATETIME()),
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_TaskLists PRIMARY KEY (Id),
    CONSTRAINT AK_TaskLists_User_Id UNIQUE (UserId, Id),
    CONSTRAINT FK_TaskLists_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT CK_Lists_Name CHECK (LEN(LTRIM(RTRIM(Name))) > 0),
    CONSTRAINT CK_Lists_Description CHECK (Description IS NULL OR DATALENGTH(Description) <= 10000),
    CONSTRAINT CK_Lists_Timestamps CHECK (UpdatedAtUtc >= CreatedAtUtc)
);
CREATE INDEX IX_TaskLists_User_Archived ON dbo.TaskLists(UserId, IsArchived, CreatedAtUtc, Id);
GO
```

### 5.2 WorkTasks

`ParentTaskId IS NULL` identifies a top-level task. Non-null identifies a microtask. The parent FK includes UserId, so a child cannot reference another user's parent. Same-list membership, one nesting level, and derived parent status are enforced by the transaction protocol in section 7.

Do not include mutable ListId in an EF alternate key: EF tracked entities cannot normally change key values. Keeping alternate keys at `(UserId, Id)` allows the PRD's task-move operation while the service validates parent/child list equality.

```sql
CREATE TABLE dbo.WorkTasks
(
    Id uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    ListId uniqueidentifier NOT NULL,
    ParentTaskId uniqueidentifier NULL,
    Title nvarchar(200) NOT NULL,
    Description nvarchar(max) NULL,
    Status tinyint NOT NULL CONSTRAINT DF_Tasks_Status DEFAULT (0),
    Priority tinyint NOT NULL CONSTRAINT DF_Tasks_Priority DEFAULT (1),
    DueDate date NULL,
    EstimatedMinutes int NULL,
    SortOrder int NOT NULL CONSTRAINT DF_Tasks_Order DEFAULT (0),
    CreatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_Tasks_Created DEFAULT (SYSUTCDATETIME()),
    UpdatedAtUtc datetime2(7) NOT NULL CONSTRAINT DF_Tasks_Updated DEFAULT (SYSUTCDATETIME()),
    CompletedAtUtc datetime2(7) NULL,
    DeletedAtUtc datetime2(7) NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_WorkTasks PRIMARY KEY (Id),
    CONSTRAINT AK_WorkTasks_User_Id UNIQUE (UserId, Id),
    CONSTRAINT FK_WorkTasks_List FOREIGN KEY (UserId, ListId) REFERENCES dbo.TaskLists(UserId, Id),
    CONSTRAINT FK_WorkTasks_Parent FOREIGN KEY (UserId, ParentTaskId) REFERENCES dbo.WorkTasks(UserId, Id),
    CONSTRAINT CK_Tasks_NotOwnParent CHECK (ParentTaskId IS NULL OR ParentTaskId <> Id),
    CONSTRAINT CK_Tasks_Title CHECK (LEN(LTRIM(RTRIM(Title))) > 0),
    CONSTRAINT CK_Tasks_Description CHECK (Description IS NULL OR DATALENGTH(Description) <= 10000),
    CONSTRAINT CK_Tasks_Status CHECK (Status IN (0, 1, 2)),
    CONSTRAINT CK_Tasks_Priority CHECK (Priority IN (0, 1, 2)),
    CONSTRAINT CK_Tasks_Estimate CHECK (EstimatedMinutes IS NULL OR EstimatedMinutes BETWEEN 1 AND 60000),
    CONSTRAINT CK_Tasks_ChildEstimate CHECK (ParentTaskId IS NULL OR EstimatedMinutes IS NOT NULL),
    CONSTRAINT CK_Tasks_Order CHECK (SortOrder >= 0),
    CONSTRAINT CK_Tasks_Completion CHECK
    (
        (Status = 2 AND CompletedAtUtc IS NOT NULL AND CompletedAtUtc >= CreatedAtUtc)
        OR (Status IN (0, 1) AND CompletedAtUtc IS NULL)
    ),
    CONSTRAINT CK_Tasks_Timestamps CHECK
    (
        UpdatedAtUtc >= CreatedAtUtc
        AND (DeletedAtUtc IS NULL OR DeletedAtUtc >= CreatedAtUtc)
    )
);
CREATE INDEX IX_Tasks_User_List_Status
    ON dbo.WorkTasks(UserId, ListId, Status, CreatedAtUtc, Id)
    INCLUDE (ParentTaskId, Priority, DueDate) WHERE DeletedAtUtc IS NULL;
CREATE INDEX IX_Tasks_User_DueDate
    ON dbo.WorkTasks(UserId, DueDate, Id)
    INCLUDE (ListId, Status, ParentTaskId) WHERE DeletedAtUtc IS NULL;
CREATE INDEX IX_Tasks_User_Parent_Order
    ON dbo.WorkTasks(UserId, ParentTaskId, SortOrder, Id)
    INCLUDE (DeletedAtUtc, Status, EstimatedMinutes, ListId);
GO
```

### 5.3 TimerSessions

`ListIdAtStart` captures historical attribution and must never change after creation. It deliberately does not track the task's current ListId. `ClosedActiveDurationMs` caches only closed-interval time; unfinished active time is computed. `IsUnfinished` is redundant by design to support a simple unique filtered index, with a CHECK preventing drift from State.

```sql
CREATE TABLE dbo.TimerSessions
(
    Id uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    TaskId uniqueidentifier NOT NULL,
    ListIdAtStart uniqueidentifier NOT NULL,
    Mode tinyint NOT NULL,
    PlannedDurationMs bigint NULL,
    State tinyint NOT NULL CONSTRAINT DF_Sessions_State DEFAULT (0),
    IsUnfinished bit NOT NULL CONSTRAINT DF_Sessions_Unfinished DEFAULT (1),
    StartedAtUtc datetime2(7) NOT NULL,
    EndedAtUtc datetime2(7) NULL,
    ClosedActiveDurationMs bigint NOT NULL CONSTRAINT DF_Sessions_Duration DEFAULT (0),
    ExpiresAtUtc datetime2(7) NULL,
    StopReason tinyint NULL,
    Notes nvarchar(2000) NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_TimerSessions PRIMARY KEY (Id),
    CONSTRAINT AK_TimerSessions_User_Id UNIQUE (UserId, Id),
    CONSTRAINT FK_Sessions_Task FOREIGN KEY (UserId, TaskId) REFERENCES dbo.WorkTasks(UserId, Id),
    CONSTRAINT FK_Sessions_List FOREIGN KEY (UserId, ListIdAtStart) REFERENCES dbo.TaskLists(UserId, Id),
    CONSTRAINT CK_Sessions_Mode CHECK
    (
        (Mode = 0 AND PlannedDurationMs IS NULL)
        OR (Mode = 1 AND PlannedDurationMs IS NOT NULL
            AND PlannedDurationMs BETWEEN 60000 AND 14400000
            AND PlannedDurationMs % 60000 = 0)
    ),
    CONSTRAINT CK_Sessions_State CHECK
    (
        (State IN (0, 1) AND IsUnfinished = 1 AND EndedAtUtc IS NULL AND StopReason IS NULL)
        OR (State = 2 AND IsUnfinished = 0 AND EndedAtUtc IS NOT NULL
            AND StopReason IS NOT NULL AND StopReason IN (0, 1))
    ),
    CONSTRAINT CK_Sessions_Expiry CHECK
    (
        (Mode = 1 AND State = 0 AND ExpiresAtUtc IS NOT NULL AND ExpiresAtUtc >= StartedAtUtc)
        OR ((Mode = 0 OR State IN (1, 2)) AND ExpiresAtUtc IS NULL)
    ),
    CONSTRAINT CK_Sessions_Duration CHECK
    (
        ClosedActiveDurationMs >= 0
        AND (Mode = 0 OR (PlannedDurationMs IS NOT NULL AND ClosedActiveDurationMs <= PlannedDurationMs))
        AND (Mode = 0 OR State = 2 OR ClosedActiveDurationMs < PlannedDurationMs)
    ),
    CONSTRAINT CK_Sessions_ElapsedReason CHECK
    (
        StopReason IS NULL OR StopReason = 0
        OR (StopReason = 1 AND Mode = 1 AND PlannedDurationMs IS NOT NULL
            AND ClosedActiveDurationMs = PlannedDurationMs)
    ),
    CONSTRAINT CK_Sessions_End CHECK (EndedAtUtc IS NULL OR EndedAtUtc >= StartedAtUtc)
);
CREATE UNIQUE INDEX UX_Sessions_OneUnfinishedPerUser
    ON dbo.TimerSessions(UserId) WHERE IsUnfinished = 1;
CREATE INDEX IX_Sessions_User_Started
    ON dbo.TimerSessions(UserId, StartedAtUtc DESC, Id)
    INCLUDE (TaskId, ListIdAtStart, Mode, State, ClosedActiveDurationMs);
CREATE INDEX IX_Sessions_User_Task
    ON dbo.TimerSessions(UserId, TaskId, StartedAtUtc, Id);
CREATE INDEX IX_Sessions_User_HistoricalList
    ON dbo.TimerSessions(UserId, ListIdAtStart, StartedAtUtc, Id);
CREATE INDEX IX_Sessions_DueCountdowns
    ON dbo.TimerSessions(ExpiresAtUtc, UserId, Id)
    WHERE Mode = 1 AND State = 0;
GO
```

### 5.4 TimerIntervals

An interval starts on start/resume and closes on pause/stop/expiry. Pauses do not create intervals. Zero-length intervals are permitted for an immediate stop. The unique filtered index permits only one open interval per session; preventing overlapping closed intervals is an application transaction rule.

```sql
CREATE TABLE dbo.TimerIntervals
(
    Id uniqueidentifier NOT NULL,
    SessionId uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    StartedAtUtc datetime2(7) NOT NULL,
    EndedAtUtc datetime2(7) NULL,
    CONSTRAINT PK_TimerIntervals PRIMARY KEY (Id),
    CONSTRAINT FK_Intervals_Session FOREIGN KEY (UserId, SessionId)
        REFERENCES dbo.TimerSessions(UserId, Id),
    CONSTRAINT CK_Intervals_End CHECK (EndedAtUtc IS NULL OR EndedAtUtc >= StartedAtUtc)
);
CREATE UNIQUE INDEX UX_Intervals_OneOpenPerSession
    ON dbo.TimerIntervals(SessionId) INCLUDE (EndedAtUtc)
    WHERE EndedAtUtc IS NULL;
CREATE INDEX IX_Intervals_User_Session_Start
    ON dbo.TimerIntervals(UserId, SessionId, StartedAtUtc, Id) INCLUDE (EndedAtUtc);
CREATE INDEX IX_Intervals_User_Start
    ON dbo.TimerIntervals(UserId, StartedAtUtc, Id) INCLUDE (EndedAtUtc, SessionId);
GO
```

## 6. Reliability table creation queries

### 6.1 IdempotencyRequests

Only completed successful command results are committed to this table, atomically with the corresponding mutation. A transaction-scoped user lock serializes an in-flight request and its replay, so no committed InProgress row is needed. Store canonical request fingerprints using an established application hashing library; do not include credentials. Retain records for at least 24 hours. After retention expires the key no longer guarantees replay, so clients must not automatically retry old commands.

```sql
CREATE TABLE dbo.IdempotencyRequests
(
    UserId uniqueidentifier NOT NULL,
    [Key] uniqueidentifier NOT NULL,
    Method varchar(10) NOT NULL,
    Route nvarchar(500) NOT NULL,
    RequestFingerprint binary(32) NOT NULL,
    ResponseStatus smallint NOT NULL,
    ResponseBody nvarchar(max) NULL,
    ResponseLocation nvarchar(1000) NULL,
    CreatedAtUtc datetime2(7) NOT NULL,
    ExpiresAtUtc datetime2(7) NOT NULL,
    CONSTRAINT PK_IdempotencyRequests PRIMARY KEY (UserId, [Key]),
    CONSTRAINT FK_Idempotency_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT CK_Idempotency_Method CHECK (Method IN ('POST', 'PUT', 'PATCH', 'DELETE')),
    CONSTRAINT CK_Idempotency_Route CHECK (LEN(LTRIM(RTRIM(Route))) > 0),
    CONSTRAINT CK_Idempotency_Status CHECK (ResponseStatus BETWEEN 200 AND 299),
    CONSTRAINT CK_Idempotency_Json CHECK (ResponseBody IS NULL OR ISJSON(ResponseBody) = 1),
    CONSTRAINT CK_Idempotency_Expiry CHECK (ExpiresAtUtc >= DATEADD(HOUR, 24, CreatedAtUtc))
);
CREATE INDEX IX_Idempotency_Expiry ON dbo.IdempotencyRequests(ExpiresAtUtc);
GO
```

### 6.2 EmailOutbox

ProtectedPayload contains the encrypted/protected recipient and confirmation/recovery message data, using the application's configured Data Protection mechanism. The worker obtains a renewable lease before sending; no database transaction stays open during a network email call. At-least-once delivery means duplicate email delivery is possible after a crash. Use the outbox ID as a provider idempotency key when supported, and make confirmation/reset operations safe to repeat.

```sql
CREATE TABLE dbo.EmailOutbox
(
    Id uniqueidentifier NOT NULL,
    UserId uniqueidentifier NOT NULL,
    MessageType tinyint NOT NULL,
    Status tinyint NOT NULL CONSTRAINT DF_Outbox_Status DEFAULT (0),
    ProtectedPayload nvarchar(max) NULL,
    CreatedAtUtc datetime2(7) NOT NULL,
    ExpiresAtUtc datetime2(7) NOT NULL,
    NextAttemptAtUtc datetime2(7) NOT NULL,
    AttemptCount int NOT NULL CONSTRAINT DF_Outbox_Attempts DEFAULT (0),
    LeaseId uniqueidentifier NULL,
    LeaseUntilUtc datetime2(7) NULL,
    SentAtUtc datetime2(7) NULL,
    ProviderMessageId nvarchar(500) NULL,
    LastErrorCode nvarchar(100) NULL,
    RowVersion rowversion NOT NULL,
    CONSTRAINT PK_EmailOutbox PRIMARY KEY (Id),
    CONSTRAINT FK_Outbox_User FOREIGN KEY (UserId) REFERENCES dbo.AspNetUsers(Id),
    CONSTRAINT CK_Outbox_Type CHECK (MessageType IN (0, 1)),
    CONSTRAINT CK_Outbox_Attempts CHECK (AttemptCount >= 0),
    CONSTRAINT CK_Outbox_Expiry CHECK (ExpiresAtUtc > CreatedAtUtc),
    CONSTRAINT CK_Outbox_NextAttempt CHECK (NextAttemptAtUtc >= CreatedAtUtc),
    CONSTRAINT CK_Outbox_Lease CHECK
    (
        (LeaseId IS NULL AND LeaseUntilUtc IS NULL)
        OR (LeaseId IS NOT NULL AND LeaseUntilUtc IS NOT NULL AND LeaseUntilUtc >= CreatedAtUtc)
    ),
    CONSTRAINT CK_Outbox_State CHECK
    (
        (Status = 0 AND ProtectedPayload IS NOT NULL AND LEN(ProtectedPayload) > 0 AND SentAtUtc IS NULL)
        OR (Status = 1 AND ProtectedPayload IS NULL AND SentAtUtc IS NOT NULL
            AND SentAtUtc >= CreatedAtUtc AND LeaseId IS NULL AND LeaseUntilUtc IS NULL)
        OR (Status = 2 AND ProtectedPayload IS NULL AND SentAtUtc IS NULL
            AND LeaseId IS NULL AND LeaseUntilUtc IS NULL)
    )
);
CREATE INDEX IX_Outbox_Pending
    ON dbo.EmailOutbox(NextAttemptAtUtc, Id)
    INCLUDE (ExpiresAtUtc, LeaseUntilUtc, AttemptCount) WHERE Status = 0;
CREATE INDEX IX_Outbox_User ON dbo.EmailOutbox(UserId, CreatedAtUtc);
GO
```

## 7. Mandatory transaction rules

### One user-scoped write lock

Every list/task/timer/conversion mutation, including worker expiry, takes the same transaction-owned exclusive application lock for that user. This deliberately serializes a single user's writes in the MVP and prevents races such as archiving a list while another request starts a timer. Different users can write concurrently. Keep these transactions short; never send email or perform HTTP calls inside them.

Use this transaction envelope around the mutation examples. `@UserId` is a bound GUID. Do not put `GO` inside it. The comment marks where the service executes its validated commands; this is an envelope, not a complete use case.

```sql
SET XACT_ABORT ON;
BEGIN TRY
    BEGIN TRANSACTION;
    DECLARE @LockResult int;
    DECLARE @LockResource nvarchar(255) =
        N'TaskMu:User:' + LOWER(CONVERT(nvarchar(36), @UserId));

    EXEC @LockResult = sys.sp_getapplock
        @Resource = @LockResource,
        @LockMode = 'Exclusive',
        @LockOwner = 'Transaction',
        @LockTimeout = 5000;

    IF @LockResult < 0
        THROW 51000, 'User write lock unavailable; retry safely.', 1;

    -- Execute one use case here on this same connection/transaction.
    -- Check idempotency before expectedVersion for a replay.
    -- Reconcile expired countdowns, then validate and mutate.
    -- Save successful idempotency result before committing.

    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
```

Handle a negative lock return explicitly. Transaction-owned locks are released at commit/rollback. [Microsoft application-lock documentation](https://learn.microsoft.com/en-us/sql/relational-databases/system-stored-procedures/sp-getapplock-transact-sql?view=sql-server-ver17)

### Rules that require service validation under that lock

| Rule | Required implementation |
| --- | --- |
| Ownership | Every query is user-scoped; related list/task/parent/session ownership also has composite FKs. |
| Hierarchy | A new child references an active top-level parent in the same list. Never allow changing ParentTaskId through general task editing. No recursive conversion or cycles. |
| Conversion | Parent must be incomplete with no existing children, including previously deleted children, and no unfinished direct session. Confirm 2-100 steps; sum 1-60,000 minutes. Preview writes nothing. |
| Child edits | Positive child estimate, total cap, and parent estimate/status update in the same transaction. Do not delete the last non-deleted child alone. |
| Parent status | All active children complete => Completed; otherwise any started/completed child or prior direct parent session => InProgress; otherwise Todo. Reopen clears completion time. |
| Archive/deletion | Reject while an affected unfinished session exists. Soft-delete a parent and its children together. Archived lists remain read-only until restored. |
| Task move | Move top-level parent and all its children, including soft-deleted children, in one transaction to an owned active list. Do not change session ListIdAtStart. |
| Timer start | Task is active, incomplete, in an active list, and has no children. No unfinished session for the user. Create session and first interval together. |
| Timer transitions | Running has exactly one open interval; Paused/Stopped have none. Closed intervals never overlap. Cache equals sum of closed intervals. Expiry is based on remaining active time. |
| Time | Event time cannot precede the preceding interval/session event. Stop after countdown expiry uses the expiry instant. No negative or excessive elapsed time. |
| Version | Existing aggregate mutations compare expectedVersion. Child mutations must also update parent RowVersion through an explicit parent UPDATE. |
| Idempotency | Same key + canonical request returns original result; different request returns conflict. Do not overwrite a previously committed result. |

CHECK constraints are row-local and SQL treats UNKNOWN differently from FALSE; the nullable-state constraints above explicitly test required non-null values. Cross-row rules are not claimed to be enforced by CHECK constraints. [Microsoft constraint documentation](https://learn.microsoft.com/en-us/sql/relational-databases/tables/unique-constraints-and-check-constraints?view=sql-server-ver17)

## 8. Account, list, and task queries

### 8.1 Safe account profile read

```sql
SELECT Id, DisplayName, Email, EmailConfirmed, TimeZoneId, CreatedAtUtc
FROM dbo.AspNetUsers
WHERE Id = @UserId;
```

Profile writes, email normalization, roles, claims, and password/account operations use Identity APIs. This read deliberately excludes password hashes and security stamps.

### 8.2 Create and list task lists

Run the insert through the section 7 envelope. Parameters: GUID `@ListId`, `@UserId`; validated name/description; server UTC `@NowUtc`.

```sql
INSERT dbo.TaskLists (Id, UserId, Name, Description, CreatedAtUtc, UpdatedAtUtc)
OUTPUT inserted.Id, inserted.Name, inserted.RowVersion
VALUES (@ListId, @UserId, @Name, @Description, @NowUtc, @NowUtc);

SELECT Id, Name, Description, IsArchived, CreatedAtUtc, RowVersion
FROM dbo.TaskLists
WHERE UserId = @UserId AND IsArchived = @IsArchived
ORDER BY CreatedAtUtc DESC, Id;
```

The application returns mutation results only after COMMIT succeeds, even when SQL OUTPUT produces a row earlier.

### 8.3 Create a top-level task

Parameters include valid priority, optional estimate/due date, and a new task GUID. This guarded insert must affect one row; zero means the list is inaccessible or archived.

```sql
INSERT dbo.WorkTasks
    (Id, UserId, ListId, Title, Description, Priority, DueDate,
     EstimatedMinutes, CreatedAtUtc, UpdatedAtUtc)
OUTPUT inserted.Id, inserted.RowVersion
SELECT @TaskId, @UserId, l.Id, @Title, @Description, @Priority,
       @DueDate, @EstimatedMinutes, @NowUtc, @NowUtc
FROM dbo.TaskLists AS l
WHERE l.Id = @ListId AND l.UserId = @UserId AND l.IsArchived = 0;

IF @@ROWCOUNT <> 1 THROW 51001, 'Active owned list not found.', 1;
```

### 8.4 Search/filter/page actionable tasks

Validate `@Page >= 1`, `@PageSize BETWEEN 1 AND 100`, and offset overflow before execution. Optional `@ListId`, `@Status`, `@Priority`, and `@DueBefore` are nullable. `@Search` is nullable text. `CHARINDEX` treats user text literally instead of interpreting LIKE wildcards. This query uses the provisioned case-insensitive collation. It returns leaf tasks; a list page showing parent containers can omit the NOT EXISTS predicate.

```sql
SELECT t.Id, t.ListId, t.ParentTaskId, t.Title, t.Status, t.Priority,
       t.DueDate, t.EstimatedMinutes, t.RowVersion,
       COUNT_BIG(*) OVER () AS TotalCount
FROM dbo.WorkTasks AS t
JOIN dbo.TaskLists AS l ON l.UserId = t.UserId AND l.Id = t.ListId
WHERE t.UserId = @UserId AND t.DeletedAtUtc IS NULL AND l.IsArchived = 0
  AND (@ListId IS NULL OR t.ListId = @ListId)
  AND (@Status IS NULL OR t.Status = @Status)
  AND (@Priority IS NULL OR t.Priority = @Priority)
  AND (@DueBefore IS NULL OR t.DueDate <= @DueBefore)
  AND (@Search IS NULL OR CHARINDEX(@Search, t.Title) > 0
       OR CHARINDEX(@Search, COALESCE(t.Description, N'')) > 0)
  AND NOT EXISTS
      (SELECT 1 FROM dbo.WorkTasks AS c
       WHERE c.UserId = t.UserId AND c.ParentTaskId = t.Id AND c.DeletedAtUtc IS NULL)
ORDER BY CASE WHEN t.DueDate IS NULL THEN 1 ELSE 0 END, t.DueDate, t.Id
OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
```

For an empty out-of-range page, no window-count row exists. Obtain totalCount with a separate COUNT_BIG using the same predicates when needed. Allowlist other sort clauses in code; never concatenate a client-provided SQL expression.

### 8.5 Concurrency-aware rename

`@ExpectedVersion` is a decoded `binary(8)` value. All writes run within the user lock. Preserve ownership and active-list checks when implementing other edits. Derived parent estimate/status changes need the additional rules in section 7.

```sql
UPDATE t
SET Title = @Title, UpdatedAtUtc = @NowUtc
OUTPUT inserted.Id, inserted.RowVersion
FROM dbo.WorkTasks AS t
JOIN dbo.TaskLists AS l ON l.UserId = t.UserId AND l.Id = t.ListId
WHERE t.UserId = @UserId AND t.Id = @TaskId
  AND t.RowVersion = @ExpectedVersion
  AND t.DeletedAtUtc IS NULL AND l.IsArchived = 0;

IF @@ROWCOUNT <> 1 THROW 51002, 'Task missing, unavailable, or version conflict.', 1;
```

The service distinguishes owned-but-stale (`409`) from inaccessible (`404`) without disclosing another user's record.

### 8.6 Soft-delete a top-level task and its children

Under the user lock, first check the parent's expectedVersion, ownership, active list, and ParentTaskId IS NULL. Reject if any unfinished session references the parent or its children. After those checks:

```sql
UPDATE dbo.WorkTasks
SET DeletedAtUtc = @NowUtc, UpdatedAtUtc = @NowUtc
WHERE UserId = @UserId AND (Id = @TaskId OR ParentTaskId = @TaskId)
  AND DeletedAtUtc IS NULL;
```

Do not DELETE TimerSessions/TimerIntervals. A single-child deletion is a separate service operation that protects the last child and recalculates the parent.

### 8.7 Move a parent and all children

Under the user lock, validate expectedVersion, a top-level active task, and owned active source/destination lists, then:

```sql
UPDATE dbo.WorkTasks
SET ListId = @DestinationListId, UpdatedAtUtc = @NowUtc
WHERE UserId = @UserId AND (Id = @TaskId OR ParentTaskId = @TaskId);
```

This includes soft-deleted children to keep structural list membership coherent. Existing sessions remain attributed to their original ListIdAtStart, even if an active task is moved.

## 9. Microtask queries

### 9.1 Preview time allocation without writes

Parameters are integers. Validate total estimate and target before this query. Integer division avoids floating-point rounding. Generated titles can be edited before confirmation.

```sql
IF @TotalMinutes IS NULL OR @TotalMinutes NOT BETWEEN 1 AND 60000
   OR @TargetMinutes IS NULL OR @TargetMinutes NOT BETWEEN 5 AND 120
    THROW 51003, 'Invalid estimate or target duration.', 1;

DECLARE @StepCount int = (@TotalMinutes + @TargetMinutes - 1) / @TargetMinutes;
IF @StepCount NOT BETWEEN 2 AND 100
    THROW 51004, 'Conversion must create 2 to 100 steps.', 1;

;WITH Steps AS
(
    SELECT 1 AS StepNumber
    UNION ALL
    SELECT StepNumber + 1 FROM Steps WHERE StepNumber < @StepCount
)
SELECT StepNumber,
       CASE WHEN StepNumber = @StepCount
            THEN @TotalMinutes - ((StepNumber - 1) * @TargetMinutes)
            ELSE @TargetMinutes END AS EstimatedMinutes
FROM Steps
ORDER BY StepNumber
OPTION (MAXRECURSION 100);
```

For 100/30 the result is 30, 30, 30, 10. On confirmation, accept the edited step list through validated DTOs, assign GUIDs and SortOrder in the API, then insert children and update the parent's estimate in one transaction. Do not trust the preview as authorization or reuse an old preview without revalidating parent state/version.

### 9.2 Read microtasks

```sql
SELECT Id, Title, Description, Status, Priority, DueDate,
       EstimatedMinutes, SortOrder, RowVersion
FROM dbo.WorkTasks
WHERE UserId = @UserId AND ParentTaskId = @ParentTaskId AND DeletedAtUtc IS NULL
ORDER BY SortOrder, Id;
```

### 9.3 Recalculate a parent's estimate and status

Run after child creation/edit/completion/deletion, inside the same transaction. `@ParentTaskId` must already identify an owned active parent with at least one remaining child. The service rejects a total over 60,000 before applying this update; the task estimate CHECK is an additional safeguard. Historical direct parent sessions indicate prior work, including an immediate zero-duration attempt.

```sql
;WITH ChildTotals AS
(
    SELECT COUNT_BIG(*) AS ChildCount,
           SUM(CONVERT(bigint, EstimatedMinutes)) AS TotalMinutes,
           SUM(CASE WHEN Status = 2 THEN 1 ELSE 0 END) AS CompletedCount,
           SUM(CASE WHEN Status IN (1, 2) THEN 1 ELSE 0 END) AS StartedCount
    FROM dbo.WorkTasks
    WHERE UserId = @UserId AND ParentTaskId = @ParentTaskId AND DeletedAtUtc IS NULL
), Derived AS
(
    SELECT ct.TotalMinutes,
           CASE WHEN ct.CompletedCount = ct.ChildCount THEN 2
                WHEN ct.StartedCount > 0 OR EXISTS
                    (SELECT 1 FROM dbo.TimerSessions AS s
                     WHERE s.UserId = @UserId AND s.TaskId = @ParentTaskId)
                THEN 1 ELSE 0 END AS NewStatus
    FROM ChildTotals AS ct WHERE ct.ChildCount > 0
)
UPDATE p
SET EstimatedMinutes = CONVERT(int, d.TotalMinutes),
    Status = d.NewStatus,
    CompletedAtUtc = CASE WHEN d.NewStatus = 2
                          THEN COALESCE(p.CompletedAtUtc, @NowUtc) ELSE NULL END,
    UpdatedAtUtc = @NowUtc
FROM dbo.WorkTasks AS p CROSS JOIN Derived AS d
WHERE p.UserId = @UserId AND p.Id = @ParentTaskId AND p.DeletedAtUtc IS NULL;
```

## 10. Timer queries and transition contract

### 10.1 Restore current timer without trusting the browser clock

`@NowUtc` is supplied once from the server. An overdue running countdown is returned as effectively stopped even if the sleeping-host worker has not persisted expiry yet. Commands must reconcile it before validating a new start. The persistent worker performs the state change; this SELECT itself has no side effects.

```sql
SELECT s.Id, s.TaskId, t.Title, s.Mode,
       CASE WHEN s.Mode = 1 AND s.State = 0 AND s.ExpiresAtUtc <= @NowUtc
            THEN 2 ELSE s.State END AS EffectiveState,
       s.PlannedDurationMs, s.ClosedActiveDurationMs,
       i.StartedAtUtc AS CurrentIntervalStartedAtUtc,
       s.ExpiresAtUtc, @NowUtc AS ServerNowUtc, s.RowVersion,
       s.ClosedActiveDurationMs +
       CASE WHEN i.Id IS NULL THEN CONVERT(bigint, 0)
            WHEN e.EffectiveEnd <= i.StartedAtUtc THEN CONVERT(bigint, 0)
            ELSE DATEDIFF_BIG(MILLISECOND, i.StartedAtUtc, e.EffectiveEnd)
       END AS EffectiveActiveDurationMs
FROM dbo.TimerSessions AS s
JOIN dbo.WorkTasks AS t ON t.UserId = s.UserId AND t.Id = s.TaskId
LEFT JOIN dbo.TimerIntervals AS i
    ON i.UserId = s.UserId AND i.SessionId = s.Id AND i.EndedAtUtc IS NULL
CROSS APPLY (VALUES
    (CASE WHEN s.Mode = 1 AND s.State = 0 AND s.ExpiresAtUtc < @NowUtc
          THEN s.ExpiresAtUtc ELSE @NowUtc END)) AS e(EffectiveEnd)
WHERE s.UserId = @UserId AND s.IsUnfinished = 1;
```

### 10.2 Due countdown discovery

```sql
SELECT TOP (100) Id, UserId, ExpiresAtUtc
FROM dbo.TimerSessions
WHERE Mode = 1 AND State = 0 AND ExpiresAtUtc <= @NowUtc
ORDER BY ExpiresAtUtc, Id;
```

Discovery does not claim a row. Process each user/session under the section 7 lock, re-read its state, and skip it if already finalized. Do not retain a stale discovery timestamp as authorization to expire a session that has since paused.

### 10.3 Transition write sequence

Every sequence below is a single application transaction. Required version/idempotency checks and task eligibility checks occur before writes. Timestamp inputs are server-generated. This table specifies all writes rather than presenting an unsafe independent INSERT for each state change.

| Action | Required writes |
| --- | --- |
| Start | Insert Running session with captured ListIdAtStart, zero closed duration, and computed expiry if countdown; insert open interval; change Todo task to InProgress; recalculate parent if child; record idempotency result. |
| Pause | Reconcile expiry first; require Running; close the open interval at now; increment closed duration by interval duration; set Paused and clear expiry; record result. |
| Resume | Require Paused; insert a new open interval; set Running; expiry = now + remaining active milliseconds for countdown; record result. |
| Stop Running | Reconcile expiry first; close open interval at now; add duration; set Stopped, IsUnfinished=0, EndedAtUtc=now, StopReason=0, ExpiresAtUtc=NULL; record notes/result. |
| Stop Paused | Set Stopped/IsUnfinished=0/end/reason/notes without opening an interval or adding paused time; record result. |
| Expire | Close interval at ExpiresAtUtc, finalize duration at planned duration, set Stopped/IsUnfinished=0/end=old expiry/reason=1, clear expiry. |

For a countdown, remaining milliseconds fit in a SQL `int` (maximum 14,400,000), so `DATEADD(MILLISECOND, CONVERT(int, @RemainingMs), @NowUtc)` is compatible with SQL Server 2022. Never use DATEADD with an unbounded count-up duration cast to int.

### 10.4 Finalize one expired countdown

This mutation fragment runs **inside** the section 7 envelope after ownership and current-state checks, for worker expiry or pre-command reconciliation. A session with no matching current state is a no-op. It validates interval/cache consistency before persisting a final total; corrupted aggregates must fail rather than silently produce incorrect time.

```sql
DECLARE @Expiry datetime2(7), @Planned bigint, @Closed bigint;
SELECT @Expiry = ExpiresAtUtc, @Planned = PlannedDurationMs,
       @Closed = ClosedActiveDurationMs
FROM dbo.TimerSessions
WHERE UserId = @UserId AND Id = @SessionId AND Mode = 1 AND State = 0
  AND ExpiresAtUtc <= @NowUtc;

IF @Expiry IS NOT NULL
BEGIN
    DECLARE @IntervalId uniqueidentifier, @IntervalStart datetime2(7);
    SELECT @IntervalId = Id, @IntervalStart = StartedAtUtc
    FROM dbo.TimerIntervals
    WHERE UserId = @UserId AND SessionId = @SessionId AND EndedAtUtc IS NULL;

    IF @IntervalId IS NULL OR @IntervalStart > @Expiry
       OR @Closed + DATEDIFF_BIG(MILLISECOND, @IntervalStart, @Expiry) <> @Planned
        THROW 51005, 'Timer interval/aggregate invariant failed.', 1;

    UPDATE dbo.TimerIntervals SET EndedAtUtc = @Expiry
    WHERE UserId = @UserId AND Id = @IntervalId;

    UPDATE dbo.TimerSessions
    SET State = 2, IsUnfinished = 0, EndedAtUtc = @Expiry,
        ClosedActiveDurationMs = @Planned, StopReason = 1, ExpiresAtUtc = NULL
    WHERE UserId = @UserId AND Id = @SessionId;
END;
```

### 10.5 Paginated timer history

The optional history date filter below is **session start time**, not interval overlap. Dashboard time uses interval overlap instead. Return deleted/archived labels without filtering historical records away. Use the same effective-duration calculation as section 10.1 for unfinished entries if displaying a live total.

```sql
SELECT s.Id, s.TaskId, t.Title, t.DeletedAtUtc,
       s.ListIdAtStart, l.Name AS HistoricalListName, l.IsArchived,
       s.Mode, s.State, s.StartedAtUtc, s.EndedAtUtc,
       s.PlannedDurationMs, s.ClosedActiveDurationMs, s.StopReason, s.Notes
FROM dbo.TimerSessions AS s
JOIN dbo.WorkTasks AS t ON t.UserId = s.UserId AND t.Id = s.TaskId
JOIN dbo.TaskLists AS l ON l.UserId = s.UserId AND l.Id = s.ListIdAtStart
WHERE s.UserId = @UserId
  AND (@TaskId IS NULL OR s.TaskId = @TaskId)
  AND (@FromUtc IS NULL OR s.StartedAtUtc >= @FromUtc)
  AND (@ToUtc IS NULL OR s.StartedAtUtc < @ToUtc)
ORDER BY s.StartedAtUtc DESC, s.Id
OFFSET @Offset ROWS FETCH NEXT @PageSize ROWS ONLY;
```

## 11. Dashboard queries

### 11.1 Current task counts and completion count

`@TodayLocal` is a date computed from the user's configured time zone. `@FromUtc` and `@ToUtc` delimit the selected reporting period, with exclusive end. `@ListId` is nullable. Empty accounts return zeros. The parent count is excluded, preventing double-counting its children.

```sql
;WITH Actionable AS
(
    SELECT t.Status, t.DueDate, t.CompletedAtUtc
    FROM dbo.WorkTasks AS t
    JOIN dbo.TaskLists AS l ON l.UserId = t.UserId AND l.Id = t.ListId
    WHERE t.UserId = @UserId AND t.DeletedAtUtc IS NULL AND l.IsArchived = 0
      AND (@ListId IS NULL OR t.ListId = @ListId)
      AND NOT EXISTS
          (SELECT 1 FROM dbo.WorkTasks AS c
           WHERE c.UserId = t.UserId AND c.ParentTaskId = t.Id AND c.DeletedAtUtc IS NULL)
)
SELECT COUNT_BIG(*) AS TotalTasks,
       COALESCE(SUM(CONVERT(bigint, CASE WHEN Status = 0 THEN 1 ELSE 0 END)), 0) AS TodoTasks,
       COALESCE(SUM(CONVERT(bigint, CASE WHEN Status = 1 THEN 1 ELSE 0 END)), 0) AS InProgressTasks,
       COALESCE(SUM(CONVERT(bigint, CASE WHEN Status = 2 THEN 1 ELSE 0 END)), 0) AS CompletedTasks,
       COALESCE(SUM(CONVERT(bigint, CASE WHEN Status <> 2 AND DueDate < @TodayLocal
                                        THEN 1 ELSE 0 END)), 0) AS OverdueTasks,
       COALESCE(SUM(CONVERT(bigint, CASE WHEN Status = 2
                    AND CompletedAtUtc >= @FromUtc AND CompletedAtUtc < @ToUtc
                    THEN 1 ELSE 0 END)), 0) AS CompletedInPeriod
FROM Actionable;
```

### 11.2 Focused time by historical list and task

This query clips each active interval to `[from, to)` and caps an unfinalized countdown at its deadline. A long-running interval that began before the period still contributes. Closed and open intervals are included exactly once. `@NowUtc` is captured once for the whole report.

```sql
;WITH EffectiveIntervals AS
(
    SELECT s.TaskId, s.ListIdAtStart, i.StartedAtUtc,
           COALESCE(i.EndedAtUtc,
               CASE WHEN s.Mode = 1 AND s.State = 0 AND s.ExpiresAtUtc < @NowUtc
                    THEN s.ExpiresAtUtc ELSE @NowUtc END) AS EffectiveEnd
    FROM dbo.TimerIntervals AS i
    JOIN dbo.TimerSessions AS s ON s.UserId = i.UserId AND s.Id = i.SessionId
    WHERE s.UserId = @UserId
      AND (@ListId IS NULL OR s.ListIdAtStart = @ListId)
      AND i.StartedAtUtc < @ToUtc
), Clipped AS
(
    SELECT TaskId, ListIdAtStart,
           CASE WHEN StartedAtUtc < @FromUtc THEN @FromUtc ELSE StartedAtUtc END AS ClipStart,
           CASE WHEN EffectiveEnd > @ToUtc THEN @ToUtc ELSE EffectiveEnd END AS ClipEnd
    FROM EffectiveIntervals
    WHERE EffectiveEnd > @FromUtc
)
SELECT TaskId, ListIdAtStart,
       SUM(DATEDIFF_BIG(MILLISECOND, ClipStart, ClipEnd)) AS ActiveDurationMs
FROM Clipped
WHERE ClipEnd > ClipStart
GROUP BY TaskId, ListIdAtStart;
```

Sum these groups for the period's total; return zero when no rows exist. Group by ListIdAtStart alone for the list chart or TaskId alone for task totals. Use the same calculation with today's/week's boundaries for their cards. Do not add stored session aggregates or parent rollups to this interval sum.

### 11.3 Daily chart including zero-activity days

The API supplies one UTC boundary pair for each requested local calendar day, including daylight-saving transitions. Validate a maximum of 366 ordered, nonoverlapping days. Build boundaries from the user's IANA time zone in .NET; do not assume every day is 24 hours or that SQL Server accepts the same zone identifiers.

The declaration below is query-local, not a persistent table. Populate `@Days` with parameterized rows or use a table-valued parameter when implementing the repository method.

```sql
DECLARE @Days TABLE
(
    LocalDate date NOT NULL PRIMARY KEY,
    StartUtc datetime2(7) NOT NULL,
    EndUtc datetime2(7) NOT NULL,
    CHECK (EndUtc > StartUtc)
);
-- Bind/insert the validated local-day UTC ranges into @Days before this SELECT.

;WITH EffectiveIntervals AS
(
    SELECT i.StartedAtUtc,
           COALESCE(i.EndedAtUtc,
               CASE WHEN s.Mode = 1 AND s.State = 0 AND s.ExpiresAtUtc < @NowUtc
                    THEN s.ExpiresAtUtc ELSE @NowUtc END) AS EffectiveEnd
    FROM dbo.TimerIntervals AS i
    JOIN dbo.TimerSessions AS s ON s.UserId = i.UserId AND s.Id = i.SessionId
    WHERE s.UserId = @UserId
      AND (@ListId IS NULL OR s.ListIdAtStart = @ListId)
      AND i.StartedAtUtc < @ToUtc
      AND (i.EndedAtUtc IS NULL OR i.EndedAtUtc > @FromUtc)
)
SELECT d.LocalDate,
       COALESCE(SUM(CASE WHEN e.StartedAtUtc IS NULL THEN CONVERT(bigint, 0)
            ELSE DATEDIFF_BIG(MILLISECOND,
                 CASE WHEN e.StartedAtUtc < d.StartUtc THEN d.StartUtc ELSE e.StartedAtUtc END,
                 CASE WHEN e.EffectiveEnd > d.EndUtc THEN d.EndUtc ELSE e.EffectiveEnd END)
            END), 0) AS ActiveDurationMs
FROM @Days AS d
LEFT JOIN EffectiveIntervals AS e
    ON e.StartedAtUtc < d.EndUtc AND e.EffectiveEnd > d.StartUtc
   AND e.EffectiveEnd > e.StartedAtUtc
GROUP BY d.LocalDate
ORDER BY d.LocalDate;
```

### 11.4 Lifetime time and parent rollup

For task details, use the section 11.2 interval calculation without a period restriction and select sessions where TaskId is the requested task **or** a child of it. Include deleted children's historical sessions in the parent's actual-time rollup. The following query returns a zero total for an owned task without time, while inaccessible tasks return no row.

```sql
SELECT p.Id, p.EstimatedMinutes,
       COALESCE(x.ActualMs, 0) AS LifetimeActiveDurationMs
FROM dbo.WorkTasks AS p
OUTER APPLY
(
    SELECT SUM(CASE WHEN e.EffectiveEnd > i.StartedAtUtc
                    THEN DATEDIFF_BIG(MILLISECOND, i.StartedAtUtc, e.EffectiveEnd)
                    ELSE CONVERT(bigint, 0) END) AS ActualMs
    FROM dbo.TimerSessions AS s
    JOIN dbo.WorkTasks AS t ON t.UserId = s.UserId AND t.Id = s.TaskId
    JOIN dbo.TimerIntervals AS i ON i.UserId = s.UserId AND i.SessionId = s.Id
    CROSS APPLY (VALUES
        (COALESCE(i.EndedAtUtc,
            CASE WHEN s.Mode = 1 AND s.State = 0 AND s.ExpiresAtUtc < @NowUtc
                 THEN s.ExpiresAtUtc ELSE @NowUtc END))) AS e(EffectiveEnd)
    WHERE s.UserId = p.UserId AND (t.Id = p.Id OR t.ParentTaskId = p.Id)
) AS x
WHERE p.UserId = @UserId AND p.Id = @TaskId;
```

For the dashboard estimate-versus-actual table, apply the actionable-task filter from section 11.1 and compare each leaf's own lifetime time with its estimate. Parent rollups belong on task details and must not be summed alongside leaf totals.

## 12. Reliability queries

### 12.1 Read an idempotent result

Run after acquiring the user lock and before validating a supplied expectedVersion. A match must also have the same Method, Route, and RequestFingerprint; otherwise return `409`. Send stored results only to that authenticated user. Use the stored ResponseLocation when replaying `201` responses.

```sql
SELECT Method, Route, RequestFingerprint, ResponseStatus, ResponseBody, ResponseLocation
FROM dbo.IdempotencyRequests
WHERE UserId = @UserId AND [Key] = @IdempotencyKey AND ExpiresAtUtc > @NowUtc;
```

If an expired row still holds the key, delete that expired row under the lock before recording a new result. Do not reuse a key while its original operation's outcome is uncertain. Save the result in the mutation transaction:

```sql
INSERT dbo.IdempotencyRequests
    (UserId, [Key], Method, Route, RequestFingerprint,
     ResponseStatus, ResponseBody, ResponseLocation, CreatedAtUtc, ExpiresAtUtc)
VALUES
    (@UserId, @IdempotencyKey, @Method, @Route, @RequestFingerprint,
     @ResponseStatus, @ResponseBody, @ResponseLocation, @NowUtc, DATEADD(HOUR, 24, @NowUtc));
```

Cleanup is bounded and may run opportunistically to avoid waking a free database continuously:

```sql
DELETE TOP (500) FROM dbo.IdempotencyRequests WHERE ExpiresAtUtc <= @NowUtc;
```

### 12.2 Claim an email for sending

`@LeaseId` is a new worker GUID, `@MaxAttempts` a positive configured limit. Execute this atomic UPDATE as a short transaction/autocommit command. SQL update locks serialize competing claims; another worker cannot steal a currently unexpired lease. No READPAST dependency is required, avoiding READ_COMMITTED_SNAPSHOT hint differences.

```sql
;WITH Candidate AS
(
    SELECT TOP (1) *
    FROM dbo.EmailOutbox WITH (UPDLOCK, ROWLOCK)
    WHERE Status = 0 AND NextAttemptAtUtc <= @NowUtc AND ExpiresAtUtc > @NowUtc
      AND AttemptCount < @MaxAttempts
      AND (LeaseUntilUtc IS NULL OR LeaseUntilUtc <= @NowUtc)
    ORDER BY NextAttemptAtUtc, Id
)
UPDATE Candidate
SET LeaseId = @LeaseId, LeaseUntilUtc = DATEADD(MINUTE, 2, @NowUtc),
    AttemptCount = AttemptCount + 1
OUTPUT inserted.Id, inserted.MessageType, inserted.ProtectedPayload,
       inserted.LeaseId, inserted.ExpiresAtUtc;
```

Do not print OUTPUT payloads in logs. Send after commit. Bound the provider call below the lease duration or renew it using the same LeaseId. On success:

```sql
UPDATE dbo.EmailOutbox
SET Status = 1, SentAtUtc = @NowUtc, ProviderMessageId = @ProviderMessageId,
    ProtectedPayload = NULL, LeaseId = NULL, LeaseUntilUtc = NULL, LastErrorCode = NULL
WHERE Id = @OutboxId AND Status = 0 AND LeaseId = @LeaseId;
```

An affected-row count of zero means the worker no longer owns the message. On retryable failure, set NextAttemptAtUtc to a bounded backoff, record only a sanitized error code, and clear both lease fields with the same ownership predicate. On expiry or exhausted retries, set Status=2, clear payload/lease, and keep SentAtUtc NULL. Do not abandon a row while another worker holds a valid lease.

## 13. Integrity checks and verification checklist

### Cache/open-interval audit

This read-only diagnostic should return no rows. Run after test transactions finish, or under a consistent snapshot, so an in-progress multi-statement transition cannot cause a false positive. Normal reporting uses committed data and does not use NOLOCK.

```sql
SELECT s.Id, s.UserId, s.State, s.ClosedActiveDurationMs,
       COALESCE(a.IntervalTotalMs, 0) AS IntervalTotalMs,
       COALESCE(a.OpenCount, 0) AS OpenCount
FROM dbo.TimerSessions AS s
OUTER APPLY
(
    SELECT SUM(CASE WHEN i.EndedAtUtc IS NOT NULL
                    THEN DATEDIFF_BIG(MILLISECOND, i.StartedAtUtc, i.EndedAtUtc)
                    ELSE CONVERT(bigint, 0) END) AS IntervalTotalMs,
           SUM(CASE WHEN i.EndedAtUtc IS NULL THEN 1 ELSE 0 END) AS OpenCount
    FROM dbo.TimerIntervals AS i
    WHERE i.UserId = s.UserId AND i.SessionId = s.Id
) AS a
WHERE s.ClosedActiveDurationMs <> COALESCE(a.IntervalTotalMs, 0)
   OR (s.State = 0 AND COALESCE(a.OpenCount, 0) <> 1)
   OR (s.State IN (1, 2) AND COALESCE(a.OpenCount, 0) <> 0);
```

### Required implementation tests

| Case | Expected result |
| --- | --- |
| Insert a task in another user's list | Composite FK rejects it. |
| Attach child to another user's parent | Composite FK rejects it. |
| Attach session/interval to another user's record | Composite FK rejects it. |
| Duplicate normalized email | Unique EmailIndex rejects it. |
| Completed task without completion timestamp | CHECK rejects it. |
| Countdown with NULL/invalid planned duration | CHECK rejects it. |
| Two unfinished sessions for one user | Filtered unique index rejects the second. |
| Two open intervals for one session | Filtered unique index rejects the second. |
| Insert 5,001 UTF-16 units of description | CHECK rejects it. |
| Concurrent timer start and list archive | User lock serializes them; service rejects whichever is no longer eligible. |
| Microtask under a microtask / different list | Service rejects it under lock. |
| Convert 100 minutes at 30-minute target | Four children: 30, 30, 30, 10; parent total 100. |
| Conversion retry with same key | Same response; no additional children. |
| 10 active + 5 paused + 7 active minutes | Interval sum 1,020,000 ms. |
| Countdown finalized late | End timestamp is deadline; final active time equals planned duration. |
| Paused session stopped | No new interval and no paused time counted. |
| Parent/task moved to another list | Historical sessions stay in original list's totals. |
| Parent soft-deleted | Children hidden; timer history remains queryable. |
| Reopen a completed child | Parent reopens and CompletedAtUtc clears. |
| Session crosses local midnight or DST change | Daily buckets partition active time without duplication. |
| Empty account or date range | Counts/time are zero; charts retain supplied dates. |
| Two workers claim an email | One valid lease owner; duplicate external delivery remains possible after a crash. |

Validate migrations and these tests against SQL Server/Azure SQL, not only EF's in-memory provider. Review generated EF defaults, key lengths, nullable columns, NO ACTION relationships, filtered indexes, rowversion mappings, and all CHECK constraints against this document before deployment. If one dashboard response uses multiple SQL statements and needs a single consistent data snapshot, use a snapshot transaction after enabling the supported database setting; one shared `@NowUtc` alone does not freeze concurrent database changes.

## 14. References and validation scope

- Product rules: [PRD](PRD.md); Angular/API and cloud architecture: [TRD](TRD.md).
- Identity mappings should be applied after the base model, with matching runtime/design-time configuration. [Identity model customization](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/customize-identity-model?view=aspnetcore-10.0)
- Database guarantees and cross-row responsibilities are documented separately above. [SQL Server constraints](https://learn.microsoft.com/en-us/sql/relational-databases/tables/unique-constraints-and-check-constraints?view=sql-server-ver17)

Validation performed: all **38 SQL blocks** parsed with Microsoft's SQL Server 2022 ScriptDom parser with **zero syntax errors**. The DDL's **13 tables and 22 explicit indexes** also passed Microsoft DacFx SQL Server 2022 model validation with **zero diagnostics**. Constraint-generated indexes are additional to those 22 explicit indexes.

These are static syntax/model checks, not live database execution or concurrency tests. Application transaction checks, Identity integration, EF mappings, and deployment migrations still need to be implemented. Run the verification cases on SQL Server/Azure SQL before treating these scripts as production migrations.
