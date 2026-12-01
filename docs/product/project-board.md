# OrbitHR project board

File-based milestone board · 1 December 2026. This is the project board for the current delivery; creating a hosted board is not required. Status tracks implementation/document handoff separately from user verification and deployment.

## Milestones

| Phase | Milestone | Status | Handoff |
| --- | --- | --- | --- |
| 0 | Product definition | **Done** | Scope, module keys, panels, tenancy decision and MVP stories documented; external actions deferred below |
| 1 | Independent repository setup | **Done — implementation** | Independent setup/startup, Resend service/configuration, script lint configuration and documentation delivered; user verification pending |
| 2 | Database and tenant isolation | **Done — implementation** | Separate roles/connections, core schema/migrations, FORCE RLS, tenant context, seeds and recovery handoff delivered; user verification pending |
| 3 | Authentication and sessions | **Done — implementation** | Credentials, login/rotating sessions, MFA, Resend invitations/recovery, session controls and protected panel entries delivered; user acceptance and staging deployment pending |
| 4 | Frontend foundation | **Done — implementation** | Shared UI primitives, responsive shells, controlled interactions, status/error/loading routes and API contracts; visual/accessibility acceptance pending |
| 5 | Super Admin | **Done — implementation** | Atomic organization provisioning/lifecycle, user invitations/access, plan matrix/cache, audit, overview and enforced settings; user acceptance/migrations pending |
| 6 | Granular RBAC | Planned | Custom role matrix and permission administration; baseline enforcement precedes protected features |
| 7 | Organization Admin | Planned | Company structure, users, module enablement and settings |
| 8 | HR core | Planned | Employees, attendance and leave; advanced onboarding remains later scope |
| 9 | Payroll and payslips | Planned | Salary structures, monthly workflow and publication; real use requires owner payroll review |
| 10 | Employee self-service | Planned | Own profile, attendance, leave and published payslips |
| 11 | Reports, notifications and audit | Planned | Dedicated analytics, full notification inbox/preferences and extended audit tools |
| 12 | Security and compliance readiness | Planned | Production security/privacy requirements; verification owned by user and relevant specialists |
| 13 | Deployment | Planned | Independent app delivery, infrastructure, secrets and Resend sending-domain readiness |
| 14 | Pilot and launch | Planned | Customer pilot, support, operations and launch decisions |

The broader phase roadmap describes the eventual product. The MVP boundary in `phase-0-product-definition.md` controls first-release scope: advanced onboarding, dedicated compliance filings and advanced reports can ship later even though they appear in the roadmap.

## Phase 0 deliverables

| Deliverable | Status | Location |
| --- | --- | --- |
| Product name and audience | Done | `phase-0-product-definition.md` |
| Existing authoritative design reference identified | Done | Frontend repository: `template/OrbitHRMS.html` |
| Stable module keys and MVP/later split | Done | Product definition; existing backend `src/domain/catalog.ts` |
| Four panel roles and scope | Done | Product definition |
| Tenant identification approach | Done | Subdomain-based production decision; domain intentionally unset |
| MVP stories and acceptance criteria | Done | `mvp-user-stories.md` |
| Phase milestones and owner-action register | Done | This board |
| Frontend screen/flow handoff | Done | Frontend repository: `docs/product-specs/orbithr-phase-0.md` |

## Deferred owner actions and external dependencies

| Action | Status | Owner / required by |
| --- | --- | --- |
| Purchase the product domain | Deferred at user's request | User; before production DNS/deployment |
| Confirm Resend sender readiness | Existing account reported by user; Phase 1 internal service now provided | User supplies existing key/sender through backend env and verifies delivery; no account was recreated |
| Book a payroll/compliance professional | Deferred at user's request | User; before relying on real payroll calculations |
| Capture design baseline screenshots and verify UI | User-owned; not performed by agent | User; during UI implementation acceptance |
| Verify implementation, CI and local services | User-owned | User; phase handoffs |

Phase 0 being Done means its product-definition documents are delivered. It does not mark deferred owner actions, application features, infrastructure, verification or merge as completed.
