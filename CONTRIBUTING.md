# Contributing to the OrbitHR backend

This is an independent pnpm repository. Use Node 22 (`.nvmrc`) and the pnpm version in `package.json`. Do not introduce a workspace/monorepo package or depend on a frontend checkout.

## Implementation

Follow `routes → controllers → services`. Routes declare endpoints/middleware and invoke controllers through the dispatcher. Controllers extract inputs and delegate. Services own business rules, persistence orchestration and provider integration. Use the existing barrels, Joi validation, structured logger and migration conventions.

For tenant endpoints, register `authenticate`, then `requireTenant`, then the existing dispatcher. In services, obtain `requireTenantContext()` and pass its transaction explicitly to every database call. Never choose an actor/tenant from request bodies or query tenant tables through an unscoped connection. Migration/seed commands use separate owner credentials; API startup never migrates. See `docs/database-and-tenancy.md` for schema/RLS conventions and the user-run schema guard.

Use Resend through the internal `Email` service for transactional messages. Configure `RESEND_API_KEY` and `RESEND_FROM_EMAIL` together; `RESEND_REPLY_TO` is optional. Never put credentials in commits, requests from the frontend, or logs. Do not add a generic public send-email endpoint.

## Commits and pull requests

Use a short descriptive, imperative subject, for example `Add organization invitation service`. Keep commits focused; a Conventional Commits prefix is optional rather than enforced. Describe the behavior, link the issue where applicable, and list migration or environment changes. Explain authorization/tenant scope for data endpoints. Use the PR template.

The existing Husky hook is retained. CI is configured in `.github/workflows/build.yml`; repository owners can require the `check` job in branch protection. No remote repository settings are changed by this source configuration.

## Verification ownership

The user performs verification. Agents do not add test cases or run tests, lint, type checking, builds, services, or browser checks unless explicitly asked. Existing commands such as `pnpm verify` and `pnpm test:integration` remain available for the user/CI. Do not claim checks passed without observed results.
