# OrbitHR implementation status

Updated 1 December 2026. The implementation guide remains the roadmap; these are delivery notes, not merged-completion claims. Historical verification below describes earlier work only; current work follows the user's implementation-only policy.

## Phase 0: product definition — DONE

Completed 1 December 2026:

- Wrote `product/phase-0-product-definition.md`: product/audience, stable module registry, MVP boundaries, panel roles and scopes, tenant identification, invitation lifecycle and cross-panel flows.
- Wrote `product/mvp-user-stories.md`: 20 MVP stories with acceptance criteria; no test cases were added.
- Created `product/project-board.md`: phase milestones, delivery status and deferred owner-action register.
- Added the frontend-owned `docs/product-specs/orbithr-phase-0.md` handoff and linked it from the product-spec index. The HTML reference and application code are unchanged.
- Marked Phase 0 done in the implementation guide as a product-definition handoff. Frontend and backend retain independent packages and their required layering.

Domain purchase and professional booking are deferred at the user's request. Screenshots and verification remain user-owned. The user reports an existing Resend setup; no Resend source integration or environment keys are present in this local backend checkout. This is recorded for follow-up, not treated as a request to recreate provider setup.

No tests, builds, lint, browser checks, email sends or other verification were performed for Phase 0.

## Phase 1: independent repository setup — DONE

Implementation handoff completed 1 December 2026. See [phase-1-handoff.md](phase-1-handoff.md).

- Replaced combined-workspace startup with backend-only `pnpm dev:local`; no frontend directory, package install or runtime is required. Added `pnpm setup:local` and a Node 22 pin.
- Added independent frontend setup/start scripts and kept API connectivity environment-based. Bootstrap no longer falls back to an unlocked install or automatically runs verification.
- Removed SMTP/Mailpit from required local service setup; added an internal Resend email service, optional paired credentials, safe failure handling and provider idempotency-key forwarding. Existing user accounts/keys are unchanged.
- Fixed Node globals in the backend ESLint configuration and provided independent contribution guides and setup documentation.
- Retained existing startup validation/readiness/logging work, CI configuration, hooks and PR templates. No tests were added or run for this delivery.
- Marked Phase 1 implementation Done in the guide and project board. Local startup, email delivery, CI, branch protection and acceptance remain for the user to verify.

## Phase 2: database and tenant isolation — DONE (implementation)

Implementation delivered 1 December 2026. See [database-and-tenancy.md](database-and-tenancy.md).

- Added separate lazy migration-owner and restricted application connections; the API no longer runs migrations and rejects privileged database roles.
- Delivered explicit local role provisioning, updated independent local startup, new env keys and existing-volume/legacy-data upgrade instructions. No credentials, volumes or databases were modified by the agent.
- Added two core migrations under the new `orbithr` schema, including identity/membership, platform catalog, tenant module/role/structure/employee/settings data, scoped audit, composite foreign keys and FORCE RLS.
- Added active-membership resolution, transaction-local tenant/actor configuration, AsyncLocalStorage and transaction-aware dispatch. The protected `/v1/tenant/context` endpoint follows routes → controller → service; authentication issuance remains Phase 3.
- Added idempotent base seeds, opt-in prototype-inspired sample data, schema-isolation guard tooling and CI configuration, plus backup/recovery instructions. Seeds create no usable login or email.
- Marked Phase 2 implementation Done in the guide and project board. No tests were added and no migrations, provisioning, seeds, schema checks, builds, CI, servers, backups or verification were executed by the agent. Actual isolation and recovery acceptance remain user-owned.

## Phase 3: authentication and sessions — DONE (implementation)

Implemented 1 December 2026. See [authentication-and-sessions.md](authentication-and-sessions.md).

- Added migration `0004-authentication`, owner-only FORCE-RLS authentication tables, fixed-operation runtime database functions, Argon2id passwords, access JWTs and hashed rotating refresh sessions with replay revocation.
- Added identity lockout, TOTP enrollment/sign-in, mandatory Super Admin MFA, optional Admin MFA, current-role/session/tenant enforcement and append-only authentication audit events.
- Added Resend invitations/resends and password recovery. Existing identities prove their current credentials before joining another tenant; invitations never overwrite an existing global password. Password changes revoke sessions.
- Added hidden-password operator provisioning for the initial platform owner and first users of existing tenants; no default passwords or live accounts were created.
- Added frontend React auth context with in-memory tokens, silent refresh, protected panel entries, recovery/invitation/MFA screens and account-security controls. Pages remain thin and all feature logic stays in containers.
- Updated configuration, logging, route documentation and setup handoff. No tests were added and no verification, migrations, seeds, services, browser checks, emails, commits, pushes or deployment were run for this delivery. Database acceptance and staging deployment remain owner actions.

## Phase 4: frontend foundation — DONE (implementation)

Implemented 1 December 2026. Frontend-owned handoff: `docs/frontend-foundation.md`.

- Added shared controlled UI primitives, prototype-derived tokens/responsive layout, four role-based shells and shared account security. Dialog/tab/toast state and behavior remain in containers.
- Added protected development component samples in every panel, render-error boundary, code-split 401/403/404 routes, announced loading states and account/module-aware overview content without invented business totals.
- Documented existing auth/session and tenant-context API contracts in OpenAPI and JSDoc; shared Axios remains the transport. No new backend endpoints or migrations were required.
- Documented intentional design differences and preserved the assigned-role switching requirement. No impersonation or auth bypass was introduced.
- No tests were added or verification performed. Rendered accessibility, viewport comparison, screenshots and staging deployment remain user-owned.

## Phase 5: Super Admin — DONE (implementation)

Implemented 1 December 2026. See [super-admin.md](super-admin.md).

- Added migrations `0005-platform-administration` and `0006-platform-auth-policy`, a session/MFA-guarded platform operation boundary, atomic tenant/default-role/structure/first-invitation provisioning and idempotent request handling.
- Delivered organization lifecycle/profile APIs, human identity invitations/access controls, version-checked plan/module matrix and metadata cache, audited paginated platform operations and real overview aggregates.
- Enforced system password minimum, session inactivity timeout and maintenance settings. Platform invitation acceptance grants the Super Admin role only after identity proof, with mandatory MFA before sign-in; suspension/disabling revoke sessions.
- Added six reference-based frontend screens with shared shells/components, container-owned logic, server pagination/search/filters, confirmations and recoverable post-commit email delivery failures.
- Updated OpenAPI, JSDoc, route documentation and setup/security handoff. No tests, verification, services, database commands, live provider sends, commits, pushes or deployment were performed.

## Current next work

Begin **Phase 6 granular RBAC and module permissions**. Phase 5 provides platform administration and baseline role enforcement; editable permission matrices and business-action authorization remain upcoming. The owner applies the new migrations and verifies the complete organization/first-Admin workflow before relying on the implementation.

## Milestone 1: stack alignment and foundation

Implemented:

- Guide aligned to Express/TypeScript, Sequelize/Umzug, React JavaScript, Tailwind, Axios, and the existing two-project layout.
- Stable catalog: nine product modules and four panel scopes. Public `GET /v1/catalog` follows route → dispatcher → controller → service. This metadata never grants permissions or exposes tenant records.
- Pure module-access rule requiring plan inclusion, organization enablement, and role permission. Enforcement middleware remains future work.
- Backend env loader supports `.env`, mode, worktree, and local files while preserving explicit process values.
- Migration CLI loads env before database imports; migration scaffold context matches Umzug and rejects invalid filenames.
- Initial local service configuration and safe env examples. The earlier Mailpit choice was replaced by Resend during Phase 1; current local infrastructure is PostgreSQL/Redis only.
- Frontend Axios catalog helper, contract validation, `/api` development proxy, and prototype-derived Tailwind tokens. The home route remains blank until the authenticated UI milestone.
- Frontend CI checks and backend CI build step. CI execution awaits repository hosting.
- Public metadata and health endpoints documented in `openapi.yaml`.

## Validation

- Backend: `pnpm run build`, `pnpm run lint`, and `pnpm test` passed; six tests cover metadata, access-rule combinations, environment precedence, health/readiness, and the catalog HTTP endpoint. The linter reports 19 existing starter-code warnings and no errors. Backend `tsc --noEmit` also passed.
- Frontend: `npm run verify` passed lint, four regression tests, production build, architecture/docs checks, and quality score 100.
- The compiled backend catalog payload passed the frontend contract parser; nine modules and four panels were verified across projects.
- Docker Compose configuration validated. Vite's resolved development configuration correctly forwards `/api/v1/catalog` and keeps telemetry disabled.
- Local infrastructure was not started, database migrations were not applied, CI was not executed on GitHub, and no live product UI/browser check was performed.

## Database milestone delivery notes

Phase 2 now provides these implementation foundations, with user verification pending:

1. Separate migration-owner/runtime roles and connections; runtime startup migrations removed.
2. New tenants/plans/entitlements/UUID identities in `orbithr`; starter `public.users` preserved.
3. Transaction-local tenant context and PostgreSQL RLS implemented; verification remains user-owned.
4. Authentication/session issuance and protected panel entries were subsequently implemented in Phase 3; full business panels remain future work.

Not implemented: granular business-action RBAC, employee management workflows, payroll or full product dashboards. Employee schema/sample seeds and the tenant-isolation infrastructure are delivered; production behavior is not verified. Local service startup and acceptance remain user-owned.
