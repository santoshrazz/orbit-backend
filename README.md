# Backend Template

A TypeScript-based Node.js backend template with Express, PostgreSQL, and automated development workflow.

## OrbitHR local development

This template is now the OrbitHR API. Product metadata is available at `GET /v1/catalog`; the initial contract is in `docs/openapi.yaml`. See `docs/OrbitHR implementation guide.md` and `docs/implementation-status.md` for scope and progress. Authentication and tenant records are not implemented yet.

Use Node 22 (see `.nvmrc`), pnpm from `package.json`, and a running Docker engine. This repository is independent of the frontend. For the managed local setup, run:

```bash
pnpm dev:local
```

This creates `.env` only if missing (with a generated local signing secret), installs this repository's locked dependencies when needed, starts PostgreSQL and Redis, provisions separate local roles, applies migrations through the owner connection, then launches the restricted API. API startup never runs migrations. Existing environment files, keys and database volumes are preserved. To force dependency installation, use `pnpm dev:local --install`. Ctrl+C stops the API; `pnpm services:down` stops its local services without removing database volumes.

For explicit manual setup:

```bash
pnpm setup:local
pnpm install --frozen-lockfile
pnpm services:up
pnpm db:provision:local
pnpm migrate:up
pnpm db:seed
pnpm start:dev
```

PostgreSQL and Redis bind to loopback, using `DB_PORT` (5432) and `REDIS_PORT` (6379). If a port is changed, keep `DB_PORT`/`REDIS_URL` consistent with it. The convenience launcher only supports a local `DB_HOST`; for an external database, use explicit start/deployment commands. The Docker bootstrap administrator, migration owner and application role must be distinct. `DB_USERNAME`/`DB_PASSWORD` are runtime-only; `MIGRATION_DB_*` are for owner commands and `DB_BOOTSTRAP_*` are for explicit local provisioning. If you already have a database volume or `.env`, read `docs/database-and-tenancy.md` before switching role names: setup never resets existing data or passwords.

Environment files load in order: `.env`, `.env.<NODE_ENV>`, `.env.worktree`, `.env.local`. Later local files override earlier files, while explicit shell/deployment values retain priority. Startup validates configuration before database/logging imports and refuses privileged runtime roles. `/health` reports liveness; `/ready` checks the restricted database/schema and configured Redis. Do not supply migration/bootstrap credentials to the deployed API.

### Transactional email

Reuse your existing Resend account. Set `RESEND_API_KEY` and the plain sender address `RESEND_FROM_EMAIL` together; optionally set `RESEND_REPLY_TO`. Both required email values can stay blank while working on non-email features. The internal `Email` service uses Resend over HTTPS with the existing Axios dependency; no SMTP service, Mailpit, new provider account or frontend email credential is required. Setup and startup do not send email. Invitation, recovery and payroll callers are built in their later phases.

### Handoff and contribution

See `docs/phase-1-handoff.md` for the Phase 1 delivery and `docs/database-and-tenancy.md` for the current Phase 2 setup, RLS model, seeds, schema guard and backup/recovery handoff. Those documents record implementation, not executed verification. `CONTRIBUTING.md` defines architecture and commit/PR guidance. Existing `pnpm verify` and CI workflows are available for the owner; agents add no tests or run verification unless explicitly requested.

## Project Structure

```
backend-template/
├── src/                          # Source code directory
│   ├── app.ts                    # Express app configuration
│   ├── bin/
│   │   └── www.ts                # Server entry point
│   ├── config/                   # Configuration files
│   │   ├── db.ts                 # Database configuration
│   │   ├── index.ts              # Config index
│   │   ├── load-env.ts           # Environment variables loader
│   │   └── migrator.ts           # Database migrator configuration
│   ├── controllers/              # Request handlers
│   │   ├── index.ts              # Controllers index
│   │   └── v1/
│   │       ├── index.ts          # V1 controllers index
│   │       └── general/
│   │           ├── general.ts    # General controller logic
│   │           └── index.ts      # General controller index
│   ├── init/
│   │   └── init.ts               # Application initialization
│   ├── middleware/               # Express middleware
│   │   ├── dispatcher.ts         # Request dispatcher middleware
│   │   ├── globalErrorHandler.ts # Global error handler
│   │   ├── index.ts              # Middleware index
│   │   └── logger.ts             # Request logger middleware
│   ├── migrations/               # Database migrations
│   │   └── 0001-create-user.ts
│   ├── routes/                   # API routes
│   │   ├── index.ts              # Routes index
│   │   └── v1/
│   │       ├── index.ts          # V1 routes index
│   │       └── general/
│   │           ├── general.ts    # General routes
│   │           └── index.ts      # General routes index
│   ├── scripts/                  # Utility scripts
│   │   ├── new-migration.ts      # Create new migration script
│   │   └── run-migration.ts      # Run migrations script
│   ├── services/                 # Business logic layer
│   │   ├── index.ts              # Services index
│   │   └── general/
│   │       ├── general.ts        # General service logic
│   │       └── index.ts          # General service index
│   ├── types/                    # TypeScript type definitions
│   │   ├── index.ts              # Types index
│   │   └── types.ts              # Type definitions
│   └── utils/                    # Utility functions
│       ├── errorHandler.ts       # Error handling utilities
│       ├── helper.ts             # Helper functions
│       ├── index.ts              # Utils index
│       └── status-codes.ts       # HTTP status codes
├── docker/                       # Docker configuration
│   ├── Dockerfile                # Docker image definition
│   └── Docker-compose.yml        # Docker Compose configuration
├── dist/                         # Compiled JavaScript output (generated)
├── node_modules/                 # Dependencies (generated)
├── eslint.config.mts             # ESLint configuration
├── nodemon.json                  # Nodemon auto-restart configuration
├── package.json                  # Project metadata and dependencies
├── pnpm-lock.yaml                # Locked dependency versions
├── sonar-project.properties      # SonarQube configuration
├── tsconfig.json                 # TypeScript configuration
└── README.md                     # This file
```

## Tech Stack

- **Runtime**: Node.js
- **Language**: TypeScript
- **Framework**: Express.js
- **Database**: PostgreSQL
- **Package Manager**: pnpm
- **Linting**: ESLint
- **Code Formatting**: Prettier
- **Development**: Nodemon, ts-node

## Installation

1. Install dependencies:

    ```bash
    pnpm install
    ```

2. Create a `.env` file with your environment variables:
    ```bash
    cp .env.example .env
    ```

## Available Scripts

### Development

```bash
pnpm start:dev
```

Starts the server with auto-restart on file changes using Nodemon.

### Production

```bash
pnpm build
pnpm start
```

Builds TypeScript to JavaScript and runs the compiled server.

### Database Migrations

```bash
pnpm migrate:create    # Create a new migration
pnpm migrate:up        # Run pending migrations
pnpm migrate:down      # Rollback last migration
pnpm migrate:status    # Check migration status
pnpm migrate:reset     # Destructive; requires ALLOW_DESTRUCTIVE_MIGRATIONS=true
```

### Code Quality

```bash
pnpm lint              # Run ESLint
pnpm lint:fix          # Fix ESLint issues
```

## Database and tenant context

The new tables live under `orbithr`; the legacy `public.users` table remains intact. `GET /v1/tenant/context` follows authentication → tenant membership resolution → dispatcher → controller → service. It requires a signed, expiring token with matching `scope: tenant` and `tenantId` plus an active membership. Token issuance remains Phase 3.

Services use `requireTenantContext()` and explicitly pass its transaction. FORCE RLS checks tenant identity and active membership; no context gives no tenant data. The migration owner has a separate policy and is never the API role.

`pnpm db:seed` populates modules/plans/settings; `pnpm db:seed --demo` adds opt-in Acme sample data without usable credentials or emails. `pnpm db:isolation:check` is an owner/CI schema guard for the user to run. Backup/recovery instructions are in `docs/database-and-tenancy.md`; no rehearsal has been performed by the agent.

## Architecture

The project follows a layered architecture:

- **Controllers**: Handle HTTP requests and responses
- **Routes**: Define API endpoints
- **Services**: Contain business logic
- **Models**: Database schema and queries
- **Middleware**: Process requests before they reach controllers
- **Utils**: Shared utility functions

## Configuration Files

- **tsconfig.json**: TypeScript compilation settings
- **eslint.config.mts**: ESLint rules and code style standards
- **nodemon.json**: Auto-restart configuration for development
- **sonar-project.properties**: SonarQube analysis configuration
- **docker-compose.yml**: Local development environment with Docker

## Development Workflow

1. Clone this backend repository independently.
2. Install Node 22 and pnpm; start your Docker engine.
3. Run `pnpm dev:local`, or follow the explicit setup commands above.
4. Supply existing Resend settings when an email workflow is needed.
5. Use `http://localhost:3000` (or configured port) for API requests. Verification is performed by the user.

## License

ISC

## Phase 3 authentication

See [authentication and session setup](docs/authentication-and-sessions.md) for required keys, migration `0004-authentication`, hidden-password initial account provisioning, login/MFA, Resend invitations/recovery, and session controls. Implementation is delivered; user acceptance and staging deployment remain pending.

## Phase 5 Super Admin

Platform overview, transactional organization setup/lifecycle, user invitations/access, plans/modules, audit and enforced security settings are implemented. Apply migrations `0005` and `0006` before use. See [Super Admin setup and handoff](docs/super-admin.md); verification and live delivery remain user-owned.
