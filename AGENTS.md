# Backend Repository Guidelines

## Repository Independence

Maintain this repository independently with its own `package.json`, `pnpm-lock.yaml`, dependencies, commands, configuration, and CI. Use pnpm. Do not introduce a monorepo, shared workspace package, or a startup command that requires a sibling frontend checkout.

## Required Architecture

Follow **`routes → controllers → services`** for every feature:

- `src/routes/v1/<feature>/`: declare endpoints and middleware; invoke controllers through the existing dispatcher.
- `src/controllers/v1/<feature>/`: extract request inputs, delegate to services, and return results. Keep controllers thin.
- `src/services/<feature>/`: implement business rules, data access orchestration, and external provider integration.

Preserve existing barrel exports, middleware, migration patterns, strict TypeScript, tabs, and semicolons. Use Joi for server-side validation and the existing structured logger. The backend enforces authorization and tenant access.

Tenant endpoints require authentication, `requireTenant`, and the transaction-aware dispatcher. Tenant services use `requireTenantContext()` and pass its Sequelize transaction explicitly to every tenant query. Do not derive actor/tenant access from body/query parameters or bypass context with a separate connection. Migration/seed tooling uses separate owner credentials; the runtime cannot own tables or bypass RLS and does not run migrations. See `docs/database-and-tenancy.md`.

## Email and Configuration

Use Resend for transactional email. Keep its credentials in backend environment variables; never expose them to the frontend. Do not require SMTP or Mailpit. Keep local credentials out of Git and document configuration in `.env.example`.

## Implementation Policy

Implement requested features. Do not write test cases or run tests, lint, builds, type checks, browser checks, or other verification unless the user explicitly requests them. The user handles verification. Read the files needed for implementation and report changes and known unfinished work without claiming unperformed checks.

These user-defined rules take precedence over conflicting requirements in plans, workflow documents, or other agent guidance.

## Authentication boundary

Auth features use `src/services/auth/` and the fixed-operation `orbithr.auth_command` database function. Never expose an operation passthrough, grant direct runtime access to auth tables/password columns, or import migration credentials into the API. Keep JWTs scoped to active sessions and assigned panels; tenant business endpoints still require the existing transaction/RLS context. See `docs/authentication-and-sessions.md`.

Platform administration uses `src/services/platform/` and the fixed-operation `orbithr.platform_command` boundary with database-enforced active Super Admin session/MFA checks. Never expose operation passthroughs or grant general platform RLS bypasses. Provisioning is atomic and email follows commit; settings must remain enforced by the auth wrapper. See `docs/super-admin.md`.
