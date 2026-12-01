# Phase 1 implementation handoff

Status: **Done — Phase 1 implementation delivered 1 December 2026. User verification pending.**

Phase 2 supersedes the original startup migration behavior below. The current launcher provisions separate roles and explicitly runs migrations before the API starts; the API itself never migrates. Use `database-and-tenancy.md` for current database setup and existing-volume instructions.

## Independent setup

This backend has its own `package.json`, `pnpm-lock.yaml`, `.nvmrc`, setup scripts and CI. It requires no frontend checkout. From this repository, `pnpm dev:local` creates a missing `.env` without overwriting an existing file, installs frozen dependencies when package/lockfile or Node-major inputs change, starts PostgreSQL/Redis and launches the API. Use `--install` to force a dependency reinstall.

Startup validates the backend environment, opens database/Redis connections and applies pending local migrations through the existing entrypoint. Configuration and provider secrets are not printed. The convenience launcher accepts only a local `DB_HOST`; external database environments use explicit deployment/start commands.

For an existing manual setup: `pnpm setup:local`, `pnpm install --frozen-lockfile`, `pnpm services:up`, then `pnpm start:dev`. `pnpm services:down` stops containers without deleting database volumes. Existing databases and `.env` files are not reset by setup.

## Backend foundation

- Joi startup validation runs before database/logging imports; development defaults and production signing-secret requirements are documented in `.env.example`.
- `/health` reports process liveness; `/ready` checks PostgreSQL and configured Redis, including before the rate limiter's first request.
- Pino uses JSON output in production and readable output locally, with credential redaction.
- Migration CLI loads/validates database environment first and closes its connection; scaffolds use the Umzug context names and safe kebab-case filenames.
- Node scripts have Node globals in ESLint configuration.
- `pnpm verify`, type-check commands, existing CI service configuration and PR templates are provided as owner/CI tooling. They were not executed for this handoff.

## Email

Use the internal `Email` service in `src/services/email/`, which calls the [Resend send-email API](https://resend.com/docs/api-reference/emails/send-email) using the existing Axios dependency. It accepts recipient(s), subject, text/HTML and a required business-event idempotency key, then returns the provider message ID. It does not expose a public email route or automatically send email during setup/startup.

Both `RESEND_API_KEY` and the plain sender address `RESEND_FROM_EMAIL` are required when sending; configure both together. `RESEND_REPLY_TO` is optional. Credentials are read lazily and never returned or logged with request bodies. Provider failures are normalized to a generic service-unavailable error. The caller owns retry scheduling and business delivery state in future invitation/password-reset/payroll workflows.

SMTP/Mailpit are removed from the required local service configuration. The user's existing Resend account and domain setup are unchanged. No account creation, DNS action or email delivery was performed.

## Frontend agreement

The frontend independently owns npm packages, `.env` setup and startup. Its API URL is configured through `VITE_API_BASE_URL` and the server-only development `API_PROXY_TARGET`. No backend code or package is imported into the frontend. Frontend routes/pages remain thin, with all feature logic in containers. UI implementation remains a later phase.

## Outstanding owner actions

- Install/run the documented commands and verify startup, shutdown, readiness and email integration with your existing environment.
- Run desired project/CI checks and enable branch protection in your hosted repositories.
- Supply the existing Resend key/sender when email workflows are needed. Domain purchase remains deferred.

No tests were added, no builds/lint/tests/browser checks were run, and no services or emails were started/sent for this handoff. Implementation completion does not claim user acceptance, CI success, merge or deployment.
