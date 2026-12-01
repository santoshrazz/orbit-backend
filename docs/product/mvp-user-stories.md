# OrbitHR MVP stories and acceptance criteria

Phase 0 requirements handoff · 1 December 2026. These are product requirements, not test cases or claims of implemented behavior. Verification belongs to the user.

| ID | Actor and story | Acceptance criteria | Delivery phase |
| --- | --- | --- | --- |
| ORB-001 | Super Admin creates an organization | Name, unique tenant slug, assigned plan and first Admin details are captured; organization starts in Trial; provisioning is atomic and retry-safe; employee count is derived from real records rather than manually invented | 2, 5 |
| ORB-002 | Super Admin suspends or restores an organization | Status is persisted and audited; suspension blocks new sign-ins and ongoing tenant API access; restoration preserves existing records | 3, 5 |
| ORB-003 | User accepts an invitation | Invitation is bound to email, scope and assigned role; an unexpired link can be used once to activate membership; expired/revoked links cannot activate it | 3, 5, 7 |
| ORB-004 | Authorized administrator resends an invite or disables a user | Resend invalidates older links; Resend delivery status is recorded without exposing tokens; disable invalidates active access; tenant administrators cannot manage other organizations | 3, 5, 7 |
| ORB-005 | User signs in to the appropriate panel | Verified membership and roles determine the panel; tenants match host/context; multiple grants allow only authorized choices; refresh/revocation and password recovery are supported | 3 |
| ORB-006 | Super Admin manages plan entitlements | Stable module keys populate the matrix; saved changes apply to assigned tenants; access decisions and navigation update; data is retained when a module is removed | 5, 6 |
| ORB-007 | Admin manages company structure | Company profile, departments, locations, reporting references and local settings persist; duplicate names are handled; archived structure cannot receive new assignments while history remains intact | 7 |
| ORB-008 | Admin controls module availability and user roles | Only plan-included modules can be enabled; permitted roles govern actions; client-side navigation never substitutes for backend enforcement; baseline roles exist before protected workflows | 3, 6, 7 |
| ORB-009 | HR creates and maintains an employee | Required personal/employment fields, joining date, work email, department, location and status persist; employee code is unique per tenant; create works without onboarding entitlement; invitations are optional and separate | 8 |
| ORB-010 | HR finds an employee and exports allowed records | Search/filter/pagination use real scoped data; profile links have stable URLs; exports apply the same access/filter rules, escape spreadsheet-sensitive cells, and exclude sensitive fields without permission | 8 |
| ORB-011 | Employee and HR use attendance | Check-in/out follows assigned shift and organization-local date; duplicate/open sessions and overnight shifts have defined handling; employee sees own history and HR sees authorized tenant logs and summaries | 8, 10 |
| ORB-012 | Employee requests leave | Type, dates and reason persist; overlap, balance, holidays and working-day policy are enforced; own request history reflects the saved status | 8, 10 |
| ORB-013 | HR decides a leave request | Authorized approval/rejection records actor and decision; one request cannot be decided twice; approved leave updates the balance ledger and summaries consistently | 8 |
| ORB-014 | HR configures salary structures | Name, components, percentages/fixed values, effective dates and employee assignments persist; preview explains gross, deductions, net and employer contributions; paid history is not overwritten by template edits | 9 |
| ORB-015 | Authorized HR runs monthly payroll | Salary/attendance/leave inputs belong to the chosen period; calculation reports progress and errors; state transitions require permission; approval locks results; reopen is restricted and audited; retries do not duplicate payroll items | 9 |
| ORB-016 | HR publishes and distributes payslips | Only approved payroll can publish; published documents match locked results; HR draft preview is separately permissioned; distribution uses Resend and retryable delivery records; delivery failures do not unpublish results | 9 |
| ORB-017 | Employee accesses their own payslips | Archive includes only own published periods; preview, print and PDF are available; pending/unpublished files and other employees' links remain inaccessible | 9, 10 |
| ORB-018 | Users see useful panel dashboards | Numbers derive from permitted data; leave decisions, employee creation and payroll publication update relevant summaries; shortcuts obey access rules; absent data has an empty state; no fabricated MRR | 5, 7, 8, 9, 10 |
| ORB-019 | User receives an actionable notification | Workflow events create recipient-scoped alerts; links open permitted screens; notification counts reflect unread alerts; email delivery is separate from durable business state | Basic flow hooks in 3, 8, 9; full inbox/preferences in 11 |
| ORB-020 | Authorized administrator reviews sensitive changes | Audit records store actor, scope, action, target and timestamp; secrets are excluded; tenant administrators see only permitted tenant events, while platform actions have explicit scope | 5–11 |

## Common requirements

- Backend features use routes → controllers → services; frontend features use routes → pages → containers, with feature logic in containers.
- Match the owning frontend's `template/OrbitHRMS.html` design; loading/error/empty and access-denied states must be designed when absent from the prototype.
- Access is enforced for API requests, direct links, exports and documents. Selecting a panel or supplying a tenant ID never grants access.
- UUID identifiers, UTC timestamps and integer paise are used consistently. Employee deletion preserves required historical payroll references.
- Domain purchase, Resend DNS/account changes and professional payroll review are owner actions deferred from Phase 0. Their completion is not implied by these requirements.
