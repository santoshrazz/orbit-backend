# OrbitHR implementation guide

*Multi-tenant HRMS and payroll SaaS · Express 5, TypeScript, PostgreSQL, Sequelize, React, Tailwind CSS · Updated 1 December 2026*

## 1. How to use this guide

Work through the phases in order. Each phase has a goal, a time estimate (for one full-time developer), a task checklist and handoff criteria. Mark a task done when its implementation or document deliverable is written; record user verification, merge and external actions separately. Agents do not write tests or run checks unless explicitly requested. Billing and payments are out of scope here, but plan entitlements (which modules each plan includes) are in scope because the prototype already uses them.

The prototype has four panels: Super Admin, Admin, HR and Employee. In the real product these are not a switch. Each user lands in the panel that matches their role.

All frontend UI work must follow the design reference in section 3b. Use the corresponding prototype screen when implementing each feature, rather than introducing a different visual style.

**Repository and implementation rules:** maintain frontend and backend as separate repositories, each with its own package manifest, lockfile, dependencies, scripts and CI. Use npm for the frontend and pnpm for the backend; no monorepo or required sibling checkout. Every backend feature follows `routes → controllers → services`, with business logic in services. Every frontend feature follows `routes → pages → containers`, with all feature logic in containers and presentational components receiving props/callbacks. Shared API helpers handle transport only. These rules apply throughout all phases. The user handles verification; agents must not add tests or run checks unless explicitly requested.

## 2. Decisions and assumptions

| Area | Choice | Why |
| --- | --- | --- |
| Backend | Node.js 22+, Express 5, strict TypeScript (CommonJS) | Extend the existing routes → dispatcher → controller → service architecture under `/v1` |
| Database | PostgreSQL 16 | Row-level security enforces tenant isolation inside the database |
| ORM and migrations | Sequelize 6, `pg`, Umzug | Reuse `src/config/db.ts`, `src/config/migrator.ts`, and versioned `src/migrations/`; pass transactions explicitly |
| Tenancy | One shared database, tenant\_id on every tenant table | Cheapest to run and simplest for one developer |
| Queue and cache | Redis with existing ioredis; BullMQ planned | Redis already supports rate limiting; introduce BullMQ when implementing workers and scheduled jobs |
| Auth | Short-lived JWT plus rotating refresh token in an httpOnly cookie | Safe for browsers, easy to revoke |
| Frontend | React 19, Vite 7, JavaScript/JSX, React Router 7 | Retain thin `src/pages/<feature>/index.jsx` wrappers and implementations in `src/containers/<feature>/` |
| Frontend styling and state | Tailwind CSS 4 through `@tailwindcss/vite`; React state/context | No SCSS or Redux. Keep theme tokens in `src/index.css`; introduce a server-state/form library only when a concrete feature requires it |
| Requests and validation | Existing shared Axios client; Joi on the backend | Extend `src/shared/axios.js` and backend route schemas; mirror useful client checks without replacing server validation |
| API | Versioned REST at `/v1`; initial OpenAPI contract in `docs/openapi.yaml` | Use existing controller/dispatcher response conventions; frontend request helpers stay in `src/apiCall/` and may use JSDoc |
| Files | Existing AWS SDK v3 S3 client and Multer; presigned uploads planned | Add authenticated document access and size/type limits before exposing HR or payroll files |
| Email | Resend, backend only | Invitations, password recovery and workflow notices; user reports an existing setup, but integration/configuration is not present in this local checkout. Domain/account actions are deferred |
| Hosting | AWS, Mumbai region (ap-south-1) | Managed services, low latency and data residency for Indian customers |
| Testing and tooling | npm for frontend; pnpm for backend; ESLint and Node test runner | Frontend `npm run verify` includes regression tests and build; backend uses `pnpm lint`, `pnpm test`, and `pnpm build` with Prettier conventions |
| Observability | Pino backend logs; optional browser OpenTelemetry and local collector stack | Telemetry exports are opt-in with `VITE_OTEL_ENABLED=true`; ordinary local development must work without the collector |
| Billing | Skipped | Add later; keep a subscription status field on tenants |

**Assumptions:** customers are Indian companies, payroll is monthly in INR, one tenant maps to one organization, and the employee panel is a web app first (mobile app later).

## 3. Architecture at a glance

- **Two scopes.** Super Admin works at platform scope with no tenant. Admin, HR and Employee work at tenant scope.
- **Request path.** Browser to the shared Axios client, Express `/v1` route, authentication/tenant/permission middleware, dispatcher, controller and service. Tenant services must receive a Sequelize transaction that uses transaction-local `set_config` for the verified tenant; PostgreSQL row-level security enforces isolation. Never derive access from a client-selected panel.
- **Access rule.** A user can use a feature only if the plan includes the module, the organization has enabled it, and the user’s role grants the permission.
- **Data rules.** Every tenant table has a tenant\_id. Money is stored as integer paise. Timestamps are UTC. Employees are soft-deleted. Identifiers are UUIDs.
- **Background work.** Payroll runs, emails, PDF generation and exports run as queue jobs, not inside web requests.

## 3a. Existing code and implementation starting point

- **UI reference:** [`react-template/template/OrbitHRMS.html`](../../react-template/template/OrbitHRMS.html) is the authoritative visual and interaction reference for all four panels. Follow section 3b when implementing frontend screens.
- **Backend extension points:** `src/routes/v1/`, `src/controllers/v1/`, `src/services/`, `src/middleware/`, `src/config/`, and `src/migrations/`. The current JWT middleware verifies tokens but does not yet implement login, sessions, role checks or tenant isolation. The initial `users` migration is starter data structure, not the final authentication model.
- **Frontend extension points:** `src/routes/routeCatalog.js`, `src/pages/`, `src/containers/`, `src/shared/axios.js`, and `src/index.css`. The current home page is blank; do not reintroduce the removed component demos or Redux.
- **Initial delivery:** local PostgreSQL/Redis configuration, safe environment examples, stable module/panel definitions, a read-only `/v1/catalog` contract and Tailwind product tokens. The required local services are PostgreSQL/Redis; email uses the internal Resend service with optional local credentials. This establishes the foundation; it does not complete authentication, RLS, payroll, or any protected panel.
- **Status:** record implemented deliverables, deferred owner actions and user verification separately. See `implementation-status.md` and the [project board](product/project-board.md).

## 3b. UI design reference and implementation rules

**Source:** [`react-template/template/OrbitHRMS.html`](../../react-template/template/OrbitHRMS.html), relative to the workspace root. The link resolves from this guide. Open the HTML in a browser and inspect the relevant panel, screen and interaction before building its React equivalent. Preserve the reference file; update it only when a design change is explicitly requested.

The implementation must preserve the reference's light visual style, information hierarchy, navigation grouping, content density and responsive behavior. Match these concrete foundations:

| Element | Reference to follow |
| --- | --- |
| Colors | Canvas `#f4f6f8`, white surfaces, muted surfaces `#f1f4f7`, text `#1e2a36`, muted text `#5f6d7a`, borders `#e1e6eb`, primary blue `#2d5f8b` and pale blue `#e8f0f7`; retain its success, warning and danger colors |
| Typography | Plus Jakarta Sans, weights 400–700, with system sans-serif fallback; 14px body text at 1.5 line height, 24px page titles, compact 12–13px labels and table text, tabular numeric figures |
| Desktop shell | Sticky 60px top bar, 232px sidebar, centered main content up to 1280px wide, and main padding of 28px top / 32px horizontal / 48px bottom |
| Components | White bordered cards with 12px corners and 20px padding; 8px control corners; compact tables, colored status pills, KPI cards, outline icons, avatars and clearly differentiated primary/secondary actions |
| Layout | 16px card-grid gaps, four-column KPI rows, two-column content/form layouts where shown, and the prototype's page-header and toolbar arrangements |
| Responsive behavior | At widths up to 900px, use a single-column shell, horizontal navigation, two-column KPI rows and reduced content padding; up to 560px, stack form fields and compact header controls. Preserve safe-area spacing and horizontal table scrolling |

### Screen coverage

- **Super Admin:** platform overview, organizations, platform users, plans/modules, roles/permissions, audit log and system settings.
- **Admin:** organization overview, company profile and structure, departments, locations and module enablement.
- **HR:** overview, employees and profiles, attendance, leave, payroll runs, salary structures, payslips, compliance, onboarding, reports and supporting screens present in the reference.
- **Employee:** dashboard, own profile, attendance, leave and payslips.

### Translate the design into the existing stack

- Rebuild the reference as reusable React JSX components with Tailwind utility classes. Keep page wrappers in `src/pages/`, feature implementations in `src/containers/`, shared shells in `src/containers/layout/`, and reusable UI in `src/components/`.
- Map the reference's CSS variables, typography and sizing into `@theme` tokens in `src/index.css`. Extend the existing OrbitHR tokens; verify them against the reference, including the font, rather than assuming the initial tokens already provide a complete match. Do not reintroduce SCSS or Redux.
- Register real routes in `src/routes/routeCatalog.js`. Replace prototype DOM manipulation, inline event handlers and global demo state with React behavior and feature helpers using the shared Axios client.
- Treat sample people, company names, dashboard figures and payroll calculations as illustrative. Use real API data and provide matching loading, empty, error, disabled and validation states. Derive panel access from authenticated identity and backend permissions; the prototype panel switch is only a way to inspect designs.
- For a screen or state absent from the HTML, reuse the nearest matching shell and component patterns, and document the extension. Record intentional visual departures and their reason in the feature's execution plan or PR.

### Visual acceptance

Compare each implemented screen with the corresponding HTML panel at the same viewport and comparable data state. Check typography, spacing, colors, alignment, navigation, table density and interactive states at desktop, tablet and mobile widths, including the 900px and 560px transitions. Capture comparison screenshots in `output/playwright/` and reference them in the PR. Verify labels, visible focus, keyboard access, `aria-current`, contrast and overflow; make necessary accessibility corrections and document any resulting design differences.

## Phase 0 · Product definition (1 week)

**Goal:** a frozen scope so the build does not drift.

**Status: DONE — product-definition handoff completed 1 December 2026.** This marks the documents and implementation decisions below as delivered, not application features or external services as verified.

- [x] Preserve the existing `react-template/template/OrbitHRMS.html` as the authoritative reference; document its four-panel flow in the frontend's `docs/product-specs/orbithr-phase-0.md`
- [x] Document all nine stable module keys, their capabilities and MVP/later scope in the [product definition](product/phase-0-product-definition.md)
- [x] Define the four panel types, platform/tenant scope, baseline roles, membership rules and authorized panel selection
- [x] Decide tenant identification: production subdomains with a configured product domain, stable slugs and server-verified tenant membership; actual domain purchase remains deferred
- [x] Define MVP foundations and business modules; keep basic employee creation independent of the later onboarding module and retain statutory correctness within payroll
- [x] Write [20 MVP user stories and acceptance criteria](product/mvp-user-stories.md), including invitation lifecycle, cross-panel updates and published-only employee payslips
- [x] Confirm the OrbitHR product name and Resend provider decision; record the local integration-location discrepancy without changing credentials or recreating an account
- [x] Create a file-based [project board](product/project-board.md) with all phases, handoffs and deferred owner actions

**Deferred/user-owned:** domain purchase and payroll/compliance professional booking are skipped for now at the user's request. Sender-domain/account readiness and the existing Resend integration location are owner follow-ups. Baseline screenshots and visual/product verification remain user-owned. These items are recorded separately on the project board and are not marked performed.

**Handoff delivered:** product scope, module keys, panel responsibilities, tenancy approach, MVP stories and milestone board are written down. Continue with the remaining Phase 1 implementation; do not claim Phase 2 data isolation or Phase 3 authentication is built.

## Phase 1 · Repository, tooling and CI (1 week)

**Goal:** independent, repeatable repository setup with the required development and CI configuration.

**Status: DONE — implementation handoff completed 1 December 2026. User verification pending.**

- [x] Maintain independent frontend/npm and backend/pnpm manifests, lockfiles, startup scripts and CI; neither repository requires a sibling checkout
- [x] Retain backend strict TypeScript and ESLint/Prettier conventions; add Node-script globals for the new tooling; retain frontend JavaScript/JSX, Tailwind and architecture tooling
- [x] Keep the existing backend Husky hook and provide repository-specific contribution/PR guides with short descriptive imperative commit subjects; no new commit-message enforcement
- [x] Provide Joi startup validation before backend database/logging imports, structured Pino output, liveness and configured-dependency readiness behavior
- [x] Retain the frontend route catalog, routes → pages → containers boundaries, path alias, shared Axios and OrbitHR design tokens
- [x] Provide local PostgreSQL/Redis Compose configuration, independent backend setup/start commands and migration startup behavior; remove mandatory SMTP/Mailpit
- [x] Add internal Resend email delivery/configuration using the existing Axios dependency, without account/DNS changes, a public send endpoint or automatic sends
- [x] Provide separate CI workflows and PR templates; existing verification commands remain owner/CI tools, not agent-run requirements
- [x] Supply safe env examples and non-overwriting local setup; generate a local signing secret only for a new backend env file, and keep Resend credentials backend-only
- [x] Document independent quick-start commands, configuration, contribution rules and handoff limitations in each repository

**Handoff:** see [Phase 1 implementation handoff](phase-1-handoff.md). Backend: `pnpm dev:local` (with Node/pnpm and Docker available). Frontend: `npm ci`, then `npm run dev:local`. For explicit setup, each README documents its own commands and API origin configuration.

**Not claimed:** no new tests or verification were performed for this handoff; local startup, provider readiness, CI execution, branch protection, merge and deployment remain user-owned. Domain purchase remains deferred. Product email callers such as invitations and password reset belong to Phase 3 onward; Phase 1 provides their internal provider service.

## Phase 2 · Database and multi-tenancy core (2 weeks)

**Goal:** tenant-scoped database access through restricted runtime credentials, transaction context and row-level security.

**Status: DONE — implementation handoff completed 1 December 2026. Database application and verification remain user-owned.**

- [x] Separate runtime and lazy migration-owner connections; remove API startup migrations and deliver explicit local provisioning/deployment commands
- [x] Add versioned `orbithr` platform/identity and tenant migrations, preserving the original `public.users` table and existing data/history
- [x] Define UUID users with unique normalized email and multiple explicit tenant memberships; keep platform roles separate from tenant roles
- [x] Add plans, modules, plan entitlements, tenants, tenant-module enablement, settings, baseline role tables, structure, employee schema and scoped audit storage
- [x] Include non-null tenant UUIDs and standard metadata on tenant tables, composite tenant foreign keys, tenant-scoped unique constraints, integer paise and employee soft deletion
- [x] Provide explicit local bootstrap/migration/runtime role provisioning and refuse privileged runtime connections; no role creation or credential rotation was executed by the agent
- [x] Add ENABLE/FORCE RLS with active-membership read/write policies, hardened membership resolution functions and explicit grants; no generic platform bypass
- [x] Implement AsyncLocalStorage context and transaction-local actor/tenant settings; integrate tenant-aware dispatch and a protected `/v1/tenant/context` route through controller/service layers
- [x] Provide idempotent plan/module/settings seeds and opt-in Acme sample data without active login credentials, invitations or emails
- [x] Provide the database schema-isolation guard command and its CI configuration for user/CI execution; the guard was not run and no test cases were added
- [x] Document setup, existing-volume migration, UUID/money/date conventions, explicit transactions, role boundaries and backup/recovery steps

**Handoff:** see [database and tenancy instructions](database-and-tenancy.md). The user runs local provisioning, migrations, seeds and any desired schema checks against the intended database. New database credentials must be added to existing `.env` files explicitly; setup does not overwrite them.

**User-owned acceptance, not marked performed:** cross-tenant API/raw-query access, write rejection, transaction/pool-reuse behavior, existing-data migration compatibility, CI execution and backup/restore rehearsal. No migrations, databases, servers, tests, builds or other verification were run by the agent. Production isolation is not claimed as verified.

## Phase 3 · Authentication and sessions (2 weeks)

**Status: Done — implementation handoff; user acceptance and staging deployment pending.**

**Goal:** secure sign-in for platform users and tenant users.

- [x] Build authentication on the Phase 2 global UUID identity table (normalized email unique per identity), tenant memberships and separate platform roles; credentials are not duplicated per tenant
- [x] Hash passwords with argon2 and enforce the password policy
- [x] Build login with a 15-minute access token and a rotating refresh token stored hashed
- [x] Resolve the tenant from the subdomain and check it matches the token
- [x] Build the invitation flow: expiring invite tokens and a set-password page
- [x] Build forgot and reset password by email
- [x] Require TOTP two-factor sign-in for Super Admins and offer it to Admins
- [x] Add rate limiting and temporary lockout after repeated failures
- [x] Add a session list with revoke and “sign out everywhere”
- [x] Extend Express `authenticate` middleware and add tenant-context and panel-scope middleware before dispatcher/controller execution
- [x] Write audit events for sign-ins, failures and password changes
- [x] Frontend: login, reset, invite-accept and two-factor screens, a React auth context with in-memory access tokens, silent refresh and protected routes per panel
- [ ] **Owner deployment pending:** Deploy a first “walking skeleton” (login and health check) to a staging environment so deployment problems surface early

**Delivered:** Argon2id credentials, 15-minute access JWTs, hashed rotating 30-day refresh sessions with replay revocation, five-attempt/15-minute lockout, Resend invitations/recovery, mandatory Super Admin TOTP, optional Admin TOTP, session controls, server-enforced panel entries and React authentication screens/context. See [authentication and sessions](authentication-and-sessions.md) for setup, initial account provisioning and API details.

**User-owned acceptance:** a Super Admin, an Admin and an Employee sign in and reach their assigned panels; tenant/panel boundaries, recovery, MFA and session behavior are verified by the user. The agent added no tests and ran no verification, migrations, servers or email sends. The staging walking skeleton requires a deployment target and remains pending; the authenticated entry screens do not claim full business dashboards.

## Phase 4 · Frontend foundation (2 weeks)

**Status: Done — implementation handoff; user visual/accessibility acceptance pending.**

**Goal:** rebuild `react-template/template/OrbitHRMS.html` as reusable, accessible React/Tailwind components, following section 3b.

- [x] Move the prototype’s light color palette, typography, spacing and surfaces into Tailwind `@theme` tokens in `src/index.css`
- [x] Build base components: button, input, select, checkbox, table, status pill, KPI card, panel card, dialog, tabs, toast, empty state, skeleton
- [x] Build the layout shell: top bar, sidebar with navigation landmark, page header
- [x] Derive the panel from the authenticated role and offer only server-assigned panel switching; do not introduce impersonation or a development authorization bypass
- [x] Add code-split routes per panel
- [x] Document API contracts in OpenAPI and add feature helpers using the existing Axios client. Keep the frontend JavaScript/JSX; use JSDoc for contracts and evaluate query caching when the first data-heavy feature needs it
- [x] Build accessible controlled React forms with client-side feedback and authoritative Joi validation on the backend. Add a form library only when complexity warrants it
- [x] Add error boundary, loading states and 401, 403 and 404 pages
- [x] Implement labels/error associations, focus rings, skip link/navigation landmarks, keyboard tabs, native modal focus confinement/return focus and aria-current; runtime accessibility acceptance remains user-owned
- [x] Document prototype-derived measurements and intentional differences in frontend `docs/frontend-foundation.md`
- [ ] **User-owned acceptance pending:** compare rendered desktop/mobile viewports, capture screenshots and verify visual/accessibility behavior
- [x] Preserve existing regression/smoke tooling. Per the user’s implementation-only policy, add no test cases or testing dependencies and run no checks

**Delivered:** reusable UI primitives, dialog/tab/toast state in containers, responsive shared shells, controlled forms, role-protected development examples, code-split status/error/loading states, tenant transport/JSDoc contracts and OpenAPI authentication contracts. Existing auth/security flows use the shared foundation. No new backend business endpoints or migrations are required.

**User-owned acceptance:** sign in under each assigned panel, open its development `/foundation` page, compare corresponding reference layouts at matching desktop/mobile widths and assess accessibility. These outcomes have not been verified or screenshotted by the agent. No tests, builds, lint, servers, browser checks or other verification were run. Implementation is Done; rendered acceptance and staging deployment remain pending. Next implementation milestone: Phase 5 Super Admin.

## Phase 5 · Super Admin module (3 weeks)

**Status: Done — implementation handoff; user acceptance and database application pending.**

**Goal:** operate the platform from the Super Admin panel.

**Backend**

- [x] Organizations API: create, list, update, suspend and activate (statuses: trial, active, suspended)
- [x] Tenant provisioning in one transaction: tenant record, default roles, default departments and locations, first Admin invitation
- [x] Block sign-in for users of a suspended tenant
- [x] Platform users API: invite, enable, disable
- [x] Plans and modules API for the plan-by-module matrix, with cached entitlements
- [x] Write an audit entry for every Super Admin action; add a filtered, paginated audit read API
- [x] System settings API: password policy, session timeout, maintenance mode
- [x] Overview endpoint: organizations, employees managed, platform users

**Frontend**

- [x] Platform overview, Organizations, Platform users, Plans and modules, Audit log and System settings pages
- [x] Server-side pagination, search and filters on every table
- [x] Deliver the create-organization → first-Admin invitation → tenant sign-in implementation; per user policy add no tests and run no verification
- [ ] **User-owned acceptance pending:** apply migrations, verify the first-Admin flow, lifecycle/access changes, entitlements, settings, audit and rendered UI

**Delivered:** real platform overview, transactional provisioning, organization lifecycle, platform/tenant invitations and global account controls, versioned plan entitlements, audited operations and enforced password/session/maintenance settings. All six Super Admin screens use shared components and container-owned logic. See [Super Admin handoff](super-admin.md) for migrations, delivery-failure handling, security boundaries and API details.

**User-owned acceptance:** create, suspend and restore an organization entirely through the UI and verify first-Admin sign-in. No migrations, tests, builds, lint, browser checks, services, provider sends or other verification were run by the agent. Implementation is Done; acceptance, staging and live provider delivery remain pending. Next: Phase 6 granular RBAC.

## Phase 6 · RBAC and module permissions (2 weeks)

**Goal:** role-wise permissions for every module.

- [ ] Define permissions as module.action keys (for example leave.approve, payroll.view)
- [ ] Create tables for roles, role\_permissions and user\_roles, scoped per tenant
- [ ] Seed system roles (Super Admin, Admin, HR Admin, Employee) and allow custom roles per tenant
- [ ] Compute effective access: plan includes module, organization enabled it, and role grants the permission
- [ ] Add `requirePermission("module.action")` Express middleware; cache permission evaluations only with explicit invalidation on role/module changes
- [ ] Add record-level rules: employees see only their own records; managers see their reports (later)
- [ ] Build the roles and permissions screen as a module-by-action matrix
- [ ] Frontend: a Can component and hook, hidden navigation, route guards and a 403 screen
- [ ] Audit every permission change
- [ ] Test the full role by endpoint matrix automatically

**Done when:** removing a permission from a role immediately hides the page and blocks the API call.

## Phase 7 · Admin (organization) panel (2 weeks)

**Goal:** each organization manages its own structure and modules.

- [ ] Company profile API and screen
- [ ] Departments with heads (create, edit, archive)
- [ ] Locations, designations, grades and holiday calendar
- [ ] Module enablement within the plan, reflected in the HR and Employee menus
- [ ] Tenant user management: invite HR admins, assign roles, disable users
- [ ] Organization settings: financial year, working days, leave year
- [ ] Logo upload to S3 for payslips and the top bar
- [ ] Make audit entries show the real actor

**Done when:** an Admin can set up a new company end to end without help from the Super Admin.

## Phase 8 · HR core: employees, onboarding, attendance, leave (5 weeks)

**Goal:** daily HR operations.

**Employees**

- [ ] Employee data model: personal, employment, bank and statutory details (encrypt sensitive fields)
- [ ] Directory with search, filters and pagination; profile page; create, edit and status change
- [ ] Document uploads through presigned S3 URLs with type and size limits
- [ ] CSV import with row-level validation and an error report; server-side CSV export

**Onboarding**

- [ ] Checklist templates and per-hire task tracking
- [ ] Creating an employee can invite them to the employee portal

**Attendance**

- [ ] Shifts, check-in and check-out API, daily log and monthly summary
- [ ] Regularization requests with approval
- [ ] Nightly job that marks absences

**Leave**

- [ ] Leave types, policies and an append-only balance ledger
- [ ] Apply, approve and reject with balance, overlap, weekend and holiday validation
- [ ] Year-end carry-forward job
- [ ] Notifications for requests and decisions

**Done when:** HR can onboard an employee, track their attendance and approve their leave, and balances stay correct.

## Phase 9 · Payroll, payslips and compliance (6 weeks)

**Goal:** accurate monthly payroll. This is the riskiest phase; do not rush it.

- [ ] Salary structure templates: components, percentage rules, effective dates and revision history
- [ ] Assign structures to employees
- [ ] Build the calculation engine as pure, deterministic, heavily unit-tested functions
- [ ] Implement PF, ESI, professional tax by state and TDS with configurable, dated rates (validated by a professional)
- [ ] Payroll run lifecycle: Draft, Calculated, Approved, Published, with locks after approval
- [ ] Allow reopening a run only with a permission and an audit entry
- [ ] Run calculations as idempotent queue jobs with progress and a per-employee error report
- [ ] Support adjustments: bonus, arrears, loans, reimbursements, one-time deductions and loss of pay days from attendance
- [ ] Generate payslip PDFs, store them in S3, publish them and email employees
- [ ] Export a bank advice file in your bank’s format
- [ ] Compliance outputs: EPF ECR data, ESI, TDS summary and Form 24Q data with a filing tracker
- [ ] Payroll register and reconciliation reports
- [ ] Restrict payroll access tightly and audit every payroll action
- [ ] Run a parallel test against a real past payroll and match it to the rupee

**Done when:** a parallel run matches a real payroll and payslips reach employees.

## Phase 10 · Employee self-service (2 weeks)

**Goal:** the employee panel on real data.

- [ ] Dashboard with today’s status, balances and latest pay
- [ ] Profile view and change requests that HR approves
- [ ] Attendance view and regularization requests
- [ ] Leave balances, apply form and request history
- [ ] Payslip list with PDF download
- [ ] Enforce “own records only” in the backend, not only in the UI
- [ ] Make every page work well on a phone

**Done when:** an employee can complete leave and payslip tasks on a phone with no HR help.

## Phase 11 · Reports, notifications and audit (2 weeks)

**Goal:** insight and communication across panels.

- [ ] Notification service: in-app and email templates with user preferences
- [ ] Reports: headcount, attrition, attendance, leave and payroll cost, with exports
- [ ] Dashboard aggregates with caching
- [ ] Audit log view for each organization’s Admin
- [ ] Add BullMQ workers and scheduled jobs using the existing Redis deployment; keep workers separate from request handlers
- [ ] Per-tenant data export and retention rules

**Done when:** dashboards load fast on a large tenant and reports match the source data.

## Phase 12 · Security, quality and compliance (2 weeks)

**Goal:** be safe to hold other companies’ payroll data.

- [ ] Write a threat model and work through an application security checklist
- [ ] Add security headers, strict CORS and CSRF protection for cookie flows
- [ ] Turn on dependency and secret scanning
- [ ] Encrypt sensitive fields with managed keys; avoid storing data you do not need
- [ ] Validate all input; scan and limit uploads
- [ ] Get an independent review of authentication and tenant isolation
- [ ] Load test with about 50 tenants and 20,000 employees
- [ ] Complete an accessibility audit
- [ ] Review obligations under India’s Digital Personal Data Protection Act: consent, retention, deletion and breach process
- [ ] Finalize end-to-end tests for every critical flow
- [ ] Have a lawyer prepare terms of service and a privacy policy

**Done when:** no high-severity findings remain open.

## Phase 13 · Infrastructure and deployment (2 weeks)

**Recommendation:** AWS in the Mumbai region with managed services, so a solo developer has little to operate. If you want to ship even faster at first, start on Render or Railway and move later; the containerized app makes that easy.

- [ ] Create separate AWS accounts or projects for staging and production
- [ ] Define infrastructure as code with Terraform or CDK
- [ ] Create the network (VPC with private subnets for the database)
- [ ] Provision RDS PostgreSQL with encryption, automated backups and point-in-time recovery
- [ ] Run the API and the worker as containers on ECS Fargate (or App Runner)
- [ ] Provision Redis (ElastiCache)
- [ ] Host the Vite build on S3 with CloudFront
- [ ] Set up DNS, plus a wildcard certificate for tenant subdomains
- [ ] Store secrets in Secrets Manager
- [ ] Configure the existing Resend sender/domain for production; keep credentials in backend secrets and leave domain/account actions to the user
- [ ] Add monitoring: CloudWatch alarms and Sentry for errors
- [ ] Build a deploy pipeline that runs database migrations before releasing
- [ ] Practice restoring a backup into a fresh database
- [ ] Write an operations runbook

**Done when:** a merge to main deploys to staging automatically and production deploys with one approval.

## Phase 14 · Pilot, launch and operate (2 weeks, then ongoing)

- [ ] Run a pilot with one or two friendly organizations
- [ ] Fix the issues found and collect feedback
- [ ] Write help articles and set up a support email
- [ ] Add a status page and uptime monitoring
- [ ] Write an incident response plan
- [ ] Build a data migration tool for customers’ existing employee data
- [ ] Complete the launch checklist and announce
- [ ] Plan the next set: billing, single sign-on, manager hierarchy, mobile app, integrations

**Done when:** a paying-ready customer runs a full payroll cycle in production.

## Appendix A · Definition of done for every task

- [ ] Code reviewed and merged with passing CI
- [ ] Unit and integration tests added
- [ ] Tenant isolation and permissions checked for new endpoints
- [ ] Audit entry added for sensitive actions
- [ ] Loading, empty and error states built
- [ ] Accessibility checked
- [ ] UI compared with the corresponding `react-template/template/OrbitHRMS.html` screen; desktop/mobile screenshot evidence and intentional differences documented
- [ ] Documented in the OpenAPI spec and README

## Appendix B · Core tables

**Platform/identity:** tenants, plans, modules, plan\_modules, users, platform\_user\_roles, system\_settings. `audit_log` explicitly supports tenant and platform scope with separate access rules.

**Tenant:** tenant\_memberships, tenant\_modules, tenant\_settings, roles, role\_permissions, user\_roles, departments, locations, designations, holidays, employees, employee\_documents, onboarding\_tasks, shifts, attendance\_records, leave\_types, leave\_policies, leave\_ledger, leave\_requests, salary\_structures, salary\_components, employee\_salaries, payroll\_runs, payroll\_items, payslips, notifications.

## Appendix C · Timeline summary

| Phase | Weeks | Cumulative |
| --- | --- | --- |
| 0 Product definition | 1 | 1 |
| 1 Repository and CI | 1 | 2 |
| 2 Database and tenancy | 2 | 4 |
| 3 Authentication | 2 | 6 |
| 4 Frontend foundation | 2 | 8 |
| 5 Super Admin | 3 | 11 |
| 6 RBAC | 2 | 13 |
| 7 Admin panel | 2 | 15 |
| 8 HR core | 5 | 20 |
| 9 Payroll and compliance | 6 | 26 |
| 10 Employee self-service | 2 | 28 |
| 11 Reports and notifications | 2 | 30 |
| 12 Security and quality | 2 | 32 |
| 13 Infrastructure | 2 | 34 |
| 14 Pilot and launch | 2 | 36 |

This is about 36 weeks of focused work. Plan for 9 to 12 months to allow for delays, learning and a launch buffer. The biggest risks are payroll accuracy (Phase 9) and tenant isolation (Phase 2); give both extra time.
