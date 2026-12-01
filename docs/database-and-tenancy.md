# Phase 2 database and tenancy handoff

Status: **Implementation delivered 1 December 2026; user verification pending.** No database commands, migrations, tests, builds, servers or other checks were run by the agent.

## Connection and privilege boundaries

| Purpose | Credentials | Responsibility |
| --- | --- | --- |
| API runtime | `DB_USERNAME`, `DB_PASSWORD` | Restricted application role; no table ownership, schema creation, superuser, role creation or RLS bypass |
| Migrations, seeds, schema inspection | `MIGRATION_DB_USERNAME`, `MIGRATION_DB_PASSWORD` | Owns the application schema/tables; explicit migration-owner policies permit provisioning with FORCE RLS |
| Local role provisioning | `DB_BOOTSTRAP_USERNAME`, `DB_BOOTSTRAP_PASSWORD` | Existing local database administrator; used only by the explicit local provisioning command |

All connections address the same `DB_HOST`, `DB_PORT` and `DB_NAME`, with existing production TLS settings. Role names are separate lowercase PostgreSQL identifiers. Production API environments must not contain owner/bootstrap credentials. Runtime env loading excludes those keys from local files, and production startup rejects privileged credentials supplied by the process environment.

The API never runs migrations on startup. Startup and readiness require an installed schema and a restricted role; they fail if the runtime connection is privileged, inherits an owning role or can create schema objects. Migrations remain an explicit deployment step before the API starts. Runtime imports do not construct the owner connection.

## Fresh local setup

From this backend repository, with Node/pnpm and Docker available:

```bash
pnpm dev:local
```

The backend-only launcher creates a missing env file, installs locked dependencies when needed, starts PostgreSQL/Redis, provisions local roles, applies migrations with owner credentials, then launches the restricted API. It does not seed data automatically. No frontend repository is required.

Explicit equivalents, for the user to run:

```bash
pnpm setup:local
pnpm install --frozen-lockfile
pnpm services:up
pnpm db:provision:local
pnpm migrate:up
pnpm db:seed
pnpm start:dev
```

`db:provision:local` only accepts a local development database. It creates missing restricted roles, refuses unsafe existing roles/memberships, does not rotate existing passwords and grants only the required schema/database permissions. For deployed infrastructure, an operator provisions equivalent roles/grants; automatic bootstrap is not used against a remote database.

## Existing database or local env

Existing `.env` files and Docker volumes are never reset by setup. Add the new keys from `.env.example` yourself:

1. Set `DB_BOOTSTRAP_*` to the existing local database administrator. Changing Compose's `POSTGRES_USER`/password does not change users in an already initialized volume.
2. Choose separate `MIGRATION_DB_*` credentials for the owner role and `DB_USERNAME`/`DB_PASSWORD` for the restricted app role. Do not keep a former Docker superuser as the runtime account.
3. Run local provisioning and migrations explicitly. An existing `public."SequelizeMeta"` history table is granted to the migration role; existing passwords and records are not reset.

The starter `public.users` table remains untouched. The new UUID identity table is `orbithr.users`. No automatic conversion or deletion of legacy users is attempted; map/import those records explicitly when authenticating existing real accounts. Rolling all migrations back can still reach the original starter migration and delete its table: do not use reset as an upgrade path.

## Schema and data conventions

`0002-orbithr-platform.ts` creates the `orbithr` schema and platform/identity tables. `0003-orbithr-tenant-core.ts` adds tenant tables, constraints, grants and policies.

- Platform catalog: `modules`, `plans`, `plan_modules`. Runtime access is read-only.
- Scoped platform/identity: `users`, `platform_user_roles`, `tenants`, `system_settings`. Identity is global, with a case-insensitive unique email and UUID primary key. An identity can have multiple explicit tenant memberships. Platform roles remain separate from tenant roles.
- Tenant core: `tenant_memberships`, `tenant_modules`, `roles`, `role_permissions`, `user_roles`, `departments`, `locations`, `employees`, `tenant_settings`.
- `audit_log` explicitly supports tenant or platform records. Runtime can read/append its tenant records only; it cannot update/delete audit records or access platform audit records.
- Every tenant table has a non-null UUID `tenant_id`, UTC `created_at`/`updated_at`, and `created_by`. Creator references may be null for initial migration/system provisioning; feature services must populate the real actor for user actions. Update triggers maintain `updated_at`.
- Composite tenant/object foreign keys prevent departments, locations, role assignments and employee/account links from crossing organizations. Employee codes and active employee work emails are unique per tenant.
- Employees use `deleted_at` for soft deletion; the runtime has no hard-delete grant. Employee codes remain reserved to preserve history. Money uses integer paise (`bigint`); services must handle amounts without unsafe JavaScript integer conversion. Joining dates are calendar dates; timestamps use `timestamptz`.
- No password hashes or active sign-ins are generated by seeds. Global email identity plus tenant memberships implements the earlier multi-membership decision; duplicate user identities per tenant are not the chosen model.

## Tenant request lifecycle

The new route is `GET /v1/tenant/context`, implemented through routes → controller → service. It is protected from its first version:

1. `authenticate` verifies the existing signed token.
2. `requireTenant` requires an expiring token with `scope: "tenant"`, a UUID `tenantId` and UUID subject. It derives a tenant slug from a configured host/application origin, not the body/query.
3. `Tenant.resolveForActor` uses a narrowly scoped owner function to resolve an active user membership and active/unexpired-trial tenant; the resolved UUID must match the token.
4. The existing dispatcher starts a managed Sequelize transaction before calling the controller. `set_config(..., true)` sets transaction-local actor/tenant UUIDs on that transaction's connection. Membership is checked again inside it.
5. AsyncLocalStorage carries the immutable identity and transaction to services. `requireTenantContext()` is mandatory for tenant data access; pass its `transaction` explicitly to every Sequelize query. Do not use an unscoped global connection, separate transaction or an untrusted caller-supplied actor ID for business data.
6. The dispatcher waits for commit before returning JSON. Failure rolls back; tenant/actor settings expire with the transaction. Nested work cannot switch the actor or tenant.

`TENANT_BASE_DOMAIN` defaults to `localhost`. Production uses `<slug>.<configured-domain>`; a shared API can resolve the allowlisted tenant application `Origin` and compare it with any tenant-bearing request host. HTTPS origins are required in production. In development only, `ALLOW_DEV_TENANT_HEADER=true` permits `X-Tenant-Slug` when a tenant hostname is unavailable; it never bypasses token/membership checks and cannot conflict with a hostname. A slug is an identifier, not a permission grant.

Authentication issuance, sessions and login routes remain Phase 3. The context endpoint cannot be used with an arbitrary legacy token or a client-selected panel. It returns the current actor's role labels and plan-included, enabled modules; this is not a general CRUD or RBAC bypass. Business action permissions and employee-own-record restrictions must be enforced by the owning feature in later phases.

## Row-level security and grants

All tenant tables have ENABLE and FORCE RLS. The application policy checks both the transaction's tenant UUID and the actor's current active membership, user status and tenant status. No context yields no tenant rows; writes require the same tenant/membership condition. Platform scope has no generic tenant-data bypass. The migration role's explicit owner policy is not granted to the runtime role, and startup rejects membership in an owning role.

Runtime access is least-privilege: tenant tables are readable within context; only structure/employee/settings tables currently permit insert/update, and audit is append-only. Memberships, plan controls and role assignments require explicit future business services/grants. The runtime cannot read password hashes, write platform settings or truncate/delete whole tenant tables. PostgreSQL constraint checks and RLS do not replace application authorization, SQL parameterization or control of database credentials.

The security-definer membership/resolution functions have a fixed `pg_catalog` search path, fully qualified table references, and no PUBLIC execution grant. They return only a boolean or permitted tenant identity, not authentication secrets. Treat all context-setting code as trusted backend infrastructure; never expose raw SQL or let request input choose an actor.

The implementation follows PostgreSQL's [RLS ownership rules](https://www.postgresql.org/docs/16/ddl-rowsecurity.html), [transaction-local settings](https://www.postgresql.org/docs/16/functions-admin.html), and [Sequelize managed transactions](https://sequelize.org/docs/v6/other-topics/transactions/). Actual database behavior still requires user acceptance.

## Seeds and schema guard

```bash
pnpm db:seed
pnpm db:seed --demo
pnpm db:isolation:check
```

The base seed inserts the nine stable modules, Starter/Growth/Enterprise plan defaults and basic system settings. Repeated runs do not reset an existing plan's edited entitlements or existing settings. `--demo` is opt-in and disabled in production: it creates an Acme trial organization, baseline tenant roles/permissions, eight prototype-inspired employees, structure/settings and a disabled system seed actor. It creates no active human accounts, usable credentials or invitation/email. If slug `acme` already exists, its data is left unchanged.

The schema guard is provided for the user/CI; it was not run by the agent. It checks required tables, restricted runtime-role properties, FORCE RLS, tenant UUID/metadata columns and membership-aware read/write policies. New unclassified `orbithr` tables are treated as tenant tables; explicit platform exceptions belong in `src/database/schema-catalog.ts`. This is a schema guard, not proof of endpoint authorization or cross-tenant behavior.

## Backup and recovery handoff

No backup or restore was performed by the agent. Before applying migrations to existing data, the user should create a backup and rehearse recovery into a separate empty database with matching roles. `backups/` and `*.dump` are ignored; keep backups encrypted and outside source control.

For local Docker PostgreSQL, create a custom-format dump (the command is for the user to execute):

```bash
mkdir -p backups
docker compose --env-file .env -f docker/docker-compose-dev.yml exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > backups/orbithr.dump
```

Restore into a separate database/server using `pg_restore --exit-on-error --dbname=<recovery-database> <dump-file>` with administrator credentials and matching owner/runtime roles already provisioned. Review schema, migration history, data, grants and tenant access there before choosing a recovery cutover. Never aim a rehearsal at the active database, and do not use `--clean` against existing data.

Rollback commands require `ALLOW_DESTRUCTIVE_MIGRATIONS=true` as an explicit operator opt-in. They are not a substitute for restoring data: core-table down migrations delete their tables and will fail rather than cascade into unknown dependencies.

## User acceptance / next phase

User-owned acceptance includes provisioning against the intended database, migration compatibility, repeated seeding, connection reuse/rollback, active/suspended tenant behavior, cross-tenant reads/writes (including queries missing a tenant filter), schema guard/CI, and a backup/restore rehearsal. No cases were written or executed by the agent.

Phase 3 adds actual login, credential lookup/verification, invitations, session refresh/revocation and baseline role enforcement. Platform provisioning and unrestricted owner functions are not exposed as public endpoints in this phase.

## Phase 3 authentication extension

Migration `0004-authentication` adds owner-only, FORCE-RLS session/token/history/audit storage and a fixed-operation SECURITY DEFINER authentication boundary for the restricted runtime. Direct runtime grants remain absent for these tables and credential columns. They are scoped platform data, explicitly classified in the isolation guard. Authentication functions enforce their own identity/session/panel rules; tenant business data continues through the existing transaction context and RLS policies. See [authentication and sessions](authentication-and-sessions.md).

## Phase 5 platform administration

Migrations `0005`/`0006` add a fixed-operation, session/MFA-authorized platform boundary and owner-only auth policy wrapper without widening runtime table privileges or bypassing tenant RLS for business endpoints. Provisioning/audit/default data are transactional; email delivery runs afterwards. Existing tenant metadata reads use versioned plan caching and fresh tenant enablement. See [super-admin.md](super-admin.md).
