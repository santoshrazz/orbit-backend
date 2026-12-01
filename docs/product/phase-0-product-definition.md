# OrbitHR product definition

Status: **Done — Phase 0 product-definition handoff, 1 December 2026.**

This document defines the initial build scope using the existing OrbitHR HTML reference and the user's architecture decisions. It does not claim that the features below have been implemented or verified. Domain purchase, professional booking and visual verification are deferred or user-owned, as recorded in the project board.

## Product and audience

OrbitHR is a web-first HRMS and monthly payroll product for Indian organizations. One tenant represents one organization, with multiple locations and departments. Currency is INR; amounts are stored in integer paise. Timestamps are stored in UTC; organization-local dates and an Asia/Kolkata default time zone govern attendance, leave and pay periods.

Frontend and backend remain independent repositories with separate packages, lockfiles, installation, startup and CI. Backend features follow `routes → controllers → services`, with business logic in services. Frontend features follow `routes → pages → containers`, with feature state, validation, handlers and API orchestration in containers. Reusable components are presentational; request helpers handle transport only.

## UI reference

The frontend repository owns `template/OrbitHRMS.html`. That HTML defines the light visual system, four panel layouts, screen hierarchy, navigation and interaction patterns. Preserve it; use the guide's section 3b for design measurements. It is a design artifact, not a runtime dependency of this backend.

Sample records, prices, dashboard counts, fixed payroll deductions and the panel switch are illustrative. Future implementation uses persisted records and server-derived access. Desktop/mobile screenshots and visual acceptance are left to the user; no screenshots or verification are claimed here.

## Module registry and scope

These stable keys match the existing backend catalog. Display labels may evolve without renaming keys.

| Key | Capability | Initial scope |
| --- | --- | --- |
| `employees` | Directory, create/edit employee, profile, department/location, status and CSV export | MVP |
| `attendance` | Shifts, check-in/out, daily logs, personal history and monthly summaries | MVP |
| `leave` | Leave types/policies, balances, requests and HR decisions | MVP |
| `salary` | Salary components, reusable structures, assignments, effective dates and preview | MVP; required by payroll |
| `payroll` | Monthly calculation and Draft → Calculated → Approved → Published workflow | MVP |
| `payslips` | HR draft preview; employee access to published slips, archive, print and PDF | MVP |
| `compliance` | Dedicated filing tracker and statutory output screens | Later |
| `onboarding` | Reusable checklist templates, per-hire tasks and progress | Later |
| `reports` | Dedicated analytics pages, advanced exports and scheduled reports | Later |

Authentication, organizations, plans/entitlements, users, baseline RBAC, organization settings and essential audit events are mandatory platform foundations, not additional billable module keys. Basic dashboard aggregates and employee CSV export ship with the owning MVP modules. Basic employee creation must not depend on the later `onboarding` module.

Deferring the dedicated compliance module does not permit inaccurate payroll. Statutory calculations and eligibility rules are part of the payroll scope; real payroll release remains conditional on the user's specialist review. No legal rates or fixed deductions in the prototype are authoritative.

## Users, panels and scope

| Panel key | Default role | Scope | Responsibilities |
| --- | --- | --- | --- |
| `super_admin` | Super Admin | Platform; no implicit tenant context | Organizations, platform users, plans/modules, platform settings and platform audit |
| `admin` | Organization Admin | One verified tenant membership | Company profile, departments, locations, tenant users/roles and module enablement |
| `hr` | HR Admin | One verified tenant membership | Employee records, attendance, leave decisions, salaries and permitted payroll actions |
| `employee` | Employee | Verified tenant and linked employee | Own profile, attendance, leave and published payslips |

Use these baseline role identifiers during authentication and initial provisioning, before the later custom-role editor. Platform roles and tenant roles are distinct. The prototype's platform-user directory mixes scopes: the real UI must label tenant membership and require an explicit platform permission to manage tenant users.

An account may have multiple explicit memberships; it receives no access merely by selecting a panel or organization. An Admin does not automatically inherit HR/payroll permissions. An account with one allowed panel lands there; an account with multiple grants gets an authenticated chooser limited to those grants. The prototype's unrestricted switch is excluded from production behavior.

## Tenant identification decision

- Production uses `<tenant-slug>.<configured-product-domain>` for tenant sessions and a reserved platform host for Super Admins. The actual domain is intentionally undecided; examples such as `acme.example.com` are placeholders.
- Tenant slugs are lowercase DNS labels, unique, 3–63 characters, with letters, digits and internal hyphens. Reserve platform/infrastructure names such as `app`, `admin`, `api`, `www`, `auth`, `mail` and `support`. Tenant slugs are stable in the MVP.
- A shared API resolves the tenant from an allowlisted application origin/host mapping and matches it to authenticated membership and token claims. A client-supplied tenant header or request body never grants access. Platform requests use an explicitly separate scope.
- Local development supports `<slug>.localhost` with a configured API origin. If host resolution is unavailable, an explicit development-only slug selector may identify the organization, with the same server-side membership checks.
- The tenant identifier used by database isolation is the UUID, not the slug. Missing, unknown, suspended or mismatched tenant context is rejected before tenant data access.

## End-to-end product flows

1. **Organization setup:** Super Admin creates a trial organization and assigns a plan; provisioning creates default structure/roles and a first Admin invitation. The Admin accepts and configures departments, locations and permitted modules.
2. **HR setup:** Admin invites HR and grants explicit permissions. HR creates employees and assigns salary structures. Creating the employee and inviting their account are distinct actions; the employee record survives invitation failure.
3. **Leave:** Employee submits a request; it appears in HR's queue. Approval/rejection records actor and reason and updates the request, balance ledger and related dashboard counts consistently. Concurrent decisions cannot debit a balance twice.
4. **Payroll:** Authorized HR calculates the chosen organization's monthly pay period, reviews issues, approves and publishes. Publication creates the employee-visible archive and latest-pay summary. Email delivery failure must not revert publication.
5. **Entitlements:** Access requires an active membership and tenant, plan inclusion, organization enablement and role permission. Plan changes affect all assigned organizations; cached decisions must be invalidated. Removed modules become inaccessible without deleting historical records. New payroll actions are blocked when entitlement is removed; a permitted administrator must restore entitlement before continuing.

## Accounts, invitations and email

User states are Invited, Active and Disabled; invitations additionally track expiry, acceptance and revocation. Resending creates a fresh invitation and invalidates older links. Disabled users and suspended organizations cannot keep using existing sessions. Memberships bind tenant roles; Super Admin accounts remain platform-scoped.

Use Resend for invitations, password resets, payroll notices and other transactional messages. Only the backend holds credentials. The user reports an existing Resend setup; its code/configuration is not present in this local checkout. Integration readiness is not a completed Phase 0 claim. Do not purchase a domain, send email or change DNS as part of product definition.

## MVP boundaries and exclusions

**Include:** role-based sign-in/session flows; organization provisioning and suspension; user invitations; baseline roles and permissions; plan-module matrix and tenant enablement; company structure/settings; employees and basic export; attendance; leave; salary structures; monthly payroll; published payslips; essential dashboards; sensitive-action audit trails; Resend message integration when account workflows are implemented.

**Later:** advanced onboarding, dedicated compliance filing screens, advanced reports, billing/payment collection, SSO, mobile apps, manager hierarchies, device/biometric attendance integrations and third-party HR integrations. Prototype prices and MRR are not revenue records: omit the MRR KPI until billing data exists, or label any retained estimate explicitly as an estimate.

**Frontend states:** each feature defines loading, empty, validation, disabled and error states. Header profile/settings links resolve within the authenticated panel. Dashboard actions and shortcuts obey the same module/permission rules as full pages. Browser refresh and direct URLs resolve real routes.

## Dependencies and handoff

Phase 1 completes independent repository setup and Resend configuration alignment. Phase 2 implements schemas, tenant-module storage, separate database roles and transaction-local RLS context. Phase 3 establishes sessions, memberships and baseline roles. Phase 4 builds the design system and panel routing. Phases 5–10 deliver business flows; RBAC enforcement exists before exposing protected business endpoints, even though the custom-role matrix is scheduled in Phase 6.

The Phase 0 scope is documented for implementation. Changes to module keys, MVP boundaries, tenancy or role scope must be recorded here and in the owning feature plan. User verification, external domain work and professional review are tracked separately in `project-board.md`.
