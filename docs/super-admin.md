# Phase 5 — Super Admin administration

Implementation delivered 1 December 2026. Verification, applying migrations, live email delivery and deployment remain user-owned. No test cases, verification commands, services, migrations, seeds, browser checks or email sends were run by the agent.

## Setup

Use the independent backend repository and pnpm. Keep the Phase 3 JWT/encryption keys and existing Resend sender/key configuration. Apply `pnpm migrate:up` with migration-owner credentials before running the new API: `0005-platform-administration` adds platform fields/operations/policy; `0006-platform-auth-policy` adds policy enforcement and platform invitation acceptance. The API never migrates automatically or loads owner credentials.

Base catalogs/plans must exist (`pnpm db:seed` is the explicit owner command if not already seeded). Provision the first Super Admin using the existing hidden-password `pnpm auth:create-user --email ... --name ... --role super_admin`; it now honors the configured minimum password length. This is setup information, not a command the agent executed.

The frontend remains a separate npm repository with its own configuration. Sign in to the platform origin, complete mandatory TOTP and open `/super-admin`. Use the configured tenant origin to accept an organization's Admin invitation. Frontend/backends retain their same-origin `/api` proxy and subdomain requirements.

## Delivered features

- **Overview:** real organization/active-organization, human identity, employee-record and pending-invitation counts; organizations by plan, recent platform activity and quick links. No revenue is inferred from plan prices.
- **Organizations:** server-paginated search/status/plan filters; transactional creation, profile/plan/trial-date edits, suspend/activate/trial status changes. Slugs stay immutable. All new workspaces start on a configurable 1–90 day trial, default 14 days.
- **Provisioning:** one transaction creates tenant, Admin/HR/Employee baseline roles/permissions, default departments (Engineering, Sales, Operations, People, Finance), a head-office location using the supplied city, module switches, tenant defaults, invited membership/role and hashed 48-hour first-Admin token. No fake employee counts or employee records are created.
- **Platform users:** server-paginated name/email search and status/role/organization filters; invite/resend Super Admin/Admin/HR/Employee identities and globally enable/disable them. Organization choices support server search. An invitation does not edit an existing active/disabled membership or overwrite a global password.
- **Plans/modules:** server-paginated searchable/filterable plan matrix, create/edit plan metadata and per-module toggles. Optional monthly price is stored in integer paise; it is catalog information, not billing. Plan keys are immutable. Optimistic entitlement versions reject stale changes with 409.
- **Audit:** filtered, server-paginated platform actions by search/action/actor/UTC date range. Successful reads and mutations are appended; credentials, hashes, MFA secrets and raw email tokens are excluded.
- **System settings:** enforce new-password minimum (12–128), inactivity timeout (5–480 minutes) and maintenance mode. Existing password hashes are not rewritten.

## Atomicity, delivery and access rules

The UI generates a provisioning request UUID and retains it when retrying a failed submission. A unique request key plus validated-payload fingerprint prevents duplicate organization creation. Reusing a key with different details returns 409. A matching retry returns the existing organization, never a second token or a repeated untracked create. Slug uniqueness also prevents duplicate workspaces across different request IDs.

Resend delivery runs **after** the provisioning transaction commits. A provider failure returns a successful saved result with `emailDelivery: failed` and instructions to resend from Platform users. The organization/membership stays saved. A matching create retry reports the existing organization; use resend to issue another single-use link. Resending invalidates the old link. No external provider call occurs inside a database transaction.

Super Admin invitations do not grant the platform role until the invite is accepted. New identities set a policy-compliant password; existing identities prove their current password and TOTP if enabled. Acceptance revokes existing sessions and requires Super Admin MFA enrollment on the next sign-in. Pending, including expired unused, invitations can be resent. Globally disabled identities must be enabled before reinviting. An enabled identity with no password returns to invited status and needs a new invitation.

Disabling a global identity affects **all** its memberships, revokes its sessions and consumes outstanding links. The UI explicitly confirms this scope. Self-disable and disabling the last active Super Admin are rejected. Enabling does not revive old sessions or links.

Suspending an organization revokes its tenant sessions and login/enrollment challenges. Existing active-membership rules also exclude suspended/expired trial tenants from sign-in and subsequent authentication. Restoration requires fresh sign-in; returning to trial does not silently extend its end date. Edit the trial end date explicitly or restore to active.

Changing a plan changes the entitlement ceiling; organization enablement switches remain separate. Newly available modules are not automatically enabled for existing organizations. Inactive plans expose no modules. Versioned plan metadata is cached per process for 60 seconds with a maximum 1,000 entries; each tenant context reads the current plan/version in its RLS transaction before reusing cache entries. Changes therefore invalidate caches across workers on their next read without Redis pub/sub. Tenant enablement is always read freshly. This cache is **not** a business-action permission grant; granular RBAC remains Phase 6. Operator SQL changes to plan/module metadata must also increment `entitlement_version` or wait for TTL expiry.

The session wrapper checks `last_activity_at` against current settings on every authentication/refresh and updates it only for authenticated activity/panel switching, not background refresh. A shorter timeout affects existing sessions immediately. Maintenance blocks tenant challenges/completion/refresh and authenticated tenant requests; active platform Super Admin sessions and public health/readiness remain available so maintenance can be switched off. Password recovery/invitation acceptance remain available without granting a tenant session. Client-safe maintenance/service messages now survive production error handling.

## Architecture and database boundary

Routes in `src/routes/v1/platform/` use guards and the dispatcher. Thin controllers in `src/controllers/v1/platform/` pass inputs to `src/services/platform/`, which owns Joi validation, request fingerprints, operation selection and post-commit Resend orchestration. No HTTP operation passthrough is exposed.

`orbithr.platform_command(op,actor,session,json)` is a fixed-operation SECURITY DEFINER function with a fixed search path and PUBLIC execution revoked. Every call independently checks a current platform-only, active, non-revoked, non-idle Super Admin session, global active identity, platform role and enrolled MFA. Writes serialize through a platform advisory lock; provisioning and its audit entry share a transaction. Its exception block rolls back partial operations before returning a controlled 400/403/404/409 result. Unexpected driver errors are sanitized by the service.

Runtime table privileges and tenant RLS are not widened. Existing tenant business endpoints still use routes → controllers → services with the transaction-local actor/tenant context. The original auth function is renamed owner-only `auth_command_v3`; runtime callers can execute only its new policy wrapper. Public policy lookup exposes only three non-secret settings. No privileged database connection is introduced into the API process.

## API

All platform endpoints require platform bearer authentication. Mutations additionally require JSON, `X-OrbitHR-Request: 1`, and the existing origin/fetch-metadata checks. See [OpenAPI](openapi.yaml) for request/response schemas.

| Endpoint | Behavior |
| --- | --- |
| GET `/v1/platform/overview` | Real aggregate overview and recent activity |
| GET/POST `/v1/platform/organizations` | List or atomic provisioning |
| PUT `/v1/platform/organizations/:id` | Profile/plan/trial end update |
| POST `/v1/platform/organizations/:id/status` | Trial, active or suspended lifecycle |
| GET `/v1/platform/users` | Human identities and invitation/membership metadata |
| POST `/v1/platform/users/invitations` | Invite/resend platform or organization user |
| POST `/v1/platform/users/:id/status` | Global enable/disable |
| GET/POST `/v1/platform/plans` | Plan matrix/list or create |
| PUT `/v1/platform/plans/:id` | Version-checked plan edit |
| POST `/v1/platform/plans/:id/module` | Version-checked single module change |
| GET `/v1/platform/audit` | Platform audit history |
| GET/PUT `/v1/platform/settings` | Current enforced authentication policy |

All list tables use `page`, `pageSize` (1–100), `search` and endpoint-specific filters. Responses include `items`, `total`, `page`, `pageSize`. Table order is stable by timestamp/key and UUID; concurrent inserts can shift offset pages. Audit reads record themselves after the result snapshot, so audit history grows with read activity. Authentication events stay in `auth_events`; this phase does not expose a combined authentication-event console. Audit retention/export and granular role editing remain later work.

## Owner handoff

Apply both migrations before using the new code. Configure actual Resend credentials/sender and verify the create-organization → first-Admin email → invitation acceptance → tenant sign-in flow. Also assess suspension/restoration, disable/enable, mandatory MFA for newly invited Super Admins, plan conflicts/cache changes, settings enforcement, audit filters and responsive UI. No such checks or live sends were performed by the agent. No commits, pushes, deployment, domain or account changes were made.

Phase 5 is Done as an implementation handoff. Next: Phase 6 granular RBAC and module permissions; the Roles and permissions navigation entry intentionally remains unavailable until that feature is implemented.
