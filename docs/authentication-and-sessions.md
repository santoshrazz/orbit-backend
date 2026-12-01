# Phase 3 — Authentication and sessions

Implemented 1 December 2026. Verification, database application and staging deployment remain owner actions. No test cases were added and no tests, lint, build, type checks, browser checks, services, migrations, seeds or email sends were run for this delivery.

## Setup and first accounts

Use Node 22 and this repository's pnpm lockfile. Install with `pnpm install --frozen-lockfile`. The added `argon2` package uses Argon2id with 64 MiB memory, three iterations and one lane; new passwords must contain 12–128 characters and cannot consist only of whitespace. Existing system-setting values are not silently overwritten; the configurable policy editor is a later phase.

Add the following to your existing backend `.env` (new env files receive generated keys through `setup:local`; existing files are preserved):

```dotenv
JWT_SECRET=<at least 32 random characters>
AUTH_ENCRYPTION_KEY=<64 hex characters representing 32 random bytes>
AUTH_APP_URL=http://localhost:5173
TENANT_BASE_DOMAIN=localhost
ALLOW_DEV_TENANT_HEADER=false
```

Generate each key separately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`. Keep the encryption key stable and backed up: it protects authenticator secrets with AES-256-GCM. Rotating it requires re-encrypting stored secrets. Set the existing `RESEND_API_KEY` and verified `RESEND_FROM_EMAIL` for invitation/recovery delivery. No provider account changes are needed.

Apply `pnpm migrate:up` with owner credentials to add migration `0004-authentication`. Provisioning/migrations are operator commands and are never performed by the deployed API. Base seeds create plans; `pnpm db:seed --demo` optionally supplies the Acme tenant/roles. Demo creation is forbidden in production. An existing expired Acme trial is not extended by re-running seeds.

Provision the initial platform administrator explicitly:

```sh
pnpm auth:create-user --email you@example.com --name "Platform Owner" --role super_admin
```

The interactive terminal prompts for a hidden password; do not put passwords in command arguments. The command refuses existing identities and refuses to provision another initial Super Admin. It sends no email. The first Super Admin sign-in requires authenticator enrollment and a valid TOTP code before any session is issued. Preserve the setup key securely; password recovery does not disable MFA. Automated MFA recovery/reset is not provided in this phase.

For an existing tenant with baseline roles, an operator can create its initial Admin or a local Employee account, each with a distinct email:

```sh
pnpm auth:create-user --email admin@example.com --name "Organization Owner" --role admin --tenant acme
pnpm auth:create-user --email employee@example.com --name "Employee" --role employee --tenant acme
```

Use authenticated invitations thereafter. New organization provisioning and full user-administration screens are Phase 5/7 work. Owner provisioning and invitation acceptance link an existing employee record by its matching normalized work email; this phase does not create employee business records.

Run the backend and independent frontend using their normal commands. Open `http://localhost:5173/login` for the platform or `http://acme.localhost:5173/login` for Acme. If local subdomains are not resolved by your environment, add the hosts entry locally; do not enable a public tenant-header bypass. `AUTH_APP_URL` must match the frontend port, including when using worktree ports.

## API and flow

All endpoints are under `/v1/auth`. Mutations require JSON and `X-OrbitHR-Request: 1`. The frontend sends this automatically. Protected endpoints require a bearer access token, an active database session and a current panel assignment.

| Method/path | Behavior |
| --- | --- |
| POST `/login` | Email/password; optional assigned panel. Returns access state, an MFA challenge, or verified-identity workspace links |
| POST `/mfa/verify` | Consumes a five-minute challenge after TOTP verification; also completes first-time enrollment |
| POST `/refresh` | Uses the HttpOnly cookie, rotates its opaque value, returns a new 15-minute access token |
| GET `/me` | Current identity and panels assigned in this session's workspace |
| POST `/switch-panel` | Selects another role actually assigned in the same tenant; rotates the refresh token |
| POST `/logout` | Revokes the current session and clears its cookie |
| GET `/sessions` | This identity's active sessions across its workspaces |
| POST `/sessions/revoke` | `{sessionId}` or `{all:true}`; revocation takes effect on subsequent API authentication |
| POST `/mfa/setup` | Admin/Super Admin password confirmation; returns a private enrollment key and challenge |
| POST `/forgot-password` | Generic response; eligible identities receive a 30-minute recovery link via Resend |
| POST `/reset-info`, `/invite-info` | Inspect the supplied email token without consuming it |
| POST `/reset-password` | Single-use token/new password; invalidates sessions and outstanding login/recovery challenges |
| POST `/invitations` | Admin invites into own tenant; Super Admin supplies an existing organization UUID; repeats resend and replace the prior link |
| POST `/accept-invite` | New identity sets a password; existing identity proves its current password and TOTP if enabled; activates only the invited membership |
| GET `/panels/{super_admin,admin,hr,employee}` | Server-enforced panel entry metadata; other panel assignments return 403 |

Login checks the global normalized email, then resolves authorized membership/roles against the requested host. Body/query tenant identifiers do not grant sign-in access. A central sign-in can offer links to authorized workspace addresses; sign-in occurs again at that workspace, keeping refresh cookies host-only. Admin membership does not imply HR/payroll access. Tenant checks run before controller execution; the existing tenant-data dispatcher/transaction/RLS boundary remains in place for business endpoints. Authentication endpoints use the separate fixed-operation function described below rather than opening a tenant data transaction.

Invitations expire after 48 hours; resetting or accepting uses atomic token consumption. Re-sending invalidates the previous invitation for that identity/tenant. Existing identities keep their global password when joining another organization. Invitations do not reactivate disabled memberships/accounts or change active users' roles. Invitation/recovery tokens are delivered in URL fragments, captured in memory and removed from browser history before application telemetry initializes. Refreshing the link page after that requires reopening the email.

## Session and security boundaries

- Access JWTs use HS256, `iss=orbithr`, `aud=orbithr-api`, UUID `sub`/`sid`, scope, panel and optional tenant ID; lifetime is 15 minutes. They remain in React memory, never local/session storage.
- Refresh tokens are 32 random bytes, SHA-256 hashed in storage, rotated on refresh/panel change, with a fixed 30-day absolute session lifetime. Old hashes are retained until expiration for replay detection. Reusing an old refresh token revokes that session family. Logout, reset and membership/account/panel changes are checked against storage on subsequent requests.
- Cookies are host-only, HttpOnly, SameSite=Strict, Path=/; production uses Secure and the `__Host-` prefix. Serve frontend `/api` through the same origin; preserve the original Host header. Vite now does so. Wildcard credentialed CORS is unsupported. Production requires HTTPS and `AUTH_APP_URL` on the configured base domain or `app.<base>`.
- Custom mutation headers, JSON, Origin checks and rejection of cross-site Fetch Metadata protect cookie operations. Trust-proxy configuration must match the deployment.
- Frontend refreshes are coalesced per tab; Web Locks serialize cookie writes across tabs in supported secure-context browsers. Browsers without Web Locks may require sign-in again after concurrent refreshes; replay detection stays fail-closed.
- Five failed credential/factor attempts lock an identity for 15 minutes. Authentication routes also have a separate 30 requests/IP/15-minute limiter; configured Redis provides shared counters. TOTP uses RFC 6238 SHA-1/six digits/30 seconds with one step of tolerance, rejects reused steps and applies atomic attempt/consumption checks. Super Admin identities enroll before receiving any session; Admin enrollment is optional.
- Owner-only, FORCE-RLS `auth_sessions`, `auth_refresh_history`, `auth_tokens` and append-only application `auth_events` hold sessions/challenges/audit. The runtime has **no direct table grants**, no password-column grant and no migration credentials. Its only added boundary is `auth_command(op,json)`, a fixed-operation SECURITY DEFINER function with a fixed search path, bound inputs and PUBLIC execution revoked. Credential lookup is available only to trusted server code; never expose this function/operation as an HTTP passthrough. The owner-only `auth_profile` helper is not executable by the runtime directly.
- `auth_events` records sign-ins, failures, MFA, invitations, password resets, provisioning, revocation and refresh reuse; unknown failed identities have a null actor. No password/hash, token, MFA secret or message content is written to audit. HTTP logging now excludes bodies, headers and query strings; storage errors are sanitized before reaching the logger.
- New auth tables are explicitly classified as scoped platform storage in the schema guard. They do not weaken tenant RLS or grant a platform-wide business-data bypass.

## Staging and acceptance handoff

The walking-skeleton code is delivered, including `/health`, `/ready`, login, protected panel entries and session controls. **It has not been deployed.** A staging target, independent hosting/reverse proxy, secrets, PostgreSQL/Redis, verified Resend sender and migration job must be configured by the owner before deployment. No live resources were created and no deployments or email sends were attempted.

Owner acceptance remains pending: apply the migration, supply keys, provision accounts, and verify Super Admin/Admin/Employee sign-in, role/tenant rejection, MFA, email links, session rotation/revocation and local/staging behavior. This is an acceptance handoff, not a claim of successful verification. Next implementation milestone: Phase 4 frontend foundation and full reference-based shared components/shells; current panels are authenticated entry screens rather than feature dashboards.

Implementation references: [node-argon2](https://github.com/ranisalt/node-argon2), [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238).

## Phase 5 updates

Apply migrations `0005` and `0006` before using the current code. The system minimum password length, session inactivity timeout and maintenance mode are now enforced. Super Admin invitations are available through platform administration, with role grants on acceptance and mandatory MFA before sign-in. See [super-admin.md](super-admin.md) for the complete handoff and the owner-only legacy auth-function boundary.
