# IMS tasks

Source of truth: [docs/SRS.md](docs/SRS.md).
Current phase: **8 — Requests and lifecycle** (implemented on `feature/requests`; DB-backed tests and merge to `develop` open).
`main` stays untouched until a release is accepted. Merge each approved phase branch into `develop` when that phase is complete, before starting the next phase.

## Working rules

- One phase, one branch, commits in the order in SRS section 14.4.
- Start each phase branch from `develop`. Merge it into `develop` after its exit check passes and it is approved; never merge phase branches into `main`.
- A requirement is done only when the behaviour works and a test proves it.
- Do not start the next phase until the current phase exit check passes and the developer approves it.

## Phase board

| Phase                    | Branch                                        | Requirements                 | Status                                                                                        |
| ------------------------ | --------------------------------------------- | ---------------------------- | --------------------------------------------------------------------------------------------- |
| 0 Planning               | `docs/planning`                               | none                         | complete for implementation; formal SRS sign-off remains open                                 |
| 1 Setup                  | `chore/project-setup`                         | NFR-05, NFR-09               | implementation merged into `develop`; branch protection and hosted CI remain                  |
| 2 Database core          | `feature/database-core`                       | BR-01, BR-02, BR-05          | implementation merged into `develop`                                                          |
| 3 Access                 | `feature/auth`                                | AUTH-01–08, AUD-01, AUD-02   | complete; merged into `develop`                                                               |
| 4 Master data            | `feature/master-data`                         | ORG-01–03, ITEM-01–03        | complete; merged into `develop`                                                               |
| 5 Stock                  | `feature/stock`                               | STK-01–06                    | complete, merged to develop; tests and UI screens for balances, movements, counts implemented |
| 6 Assets and allocation  | `feature/assets`, then `feature/allocation`   | AST-01–06, ALC-01–08         | complete (`7f5d888`)                                                                          |
| 7 Import and v1.0        | `feature/data-import`, `release/v1.0.0`       | IMP-01, RPT-01, RPT-02       | implementation merged into `develop` (`72b39e4`); deploy & tag open                           |
| 8 Requests and lifecycle | `feature/requests`, `feature/onboarding-exit` | REQ-01–06, EMP-01–05, NTF-01 | complete; merged into `develop`                                                               |
| 9 Maintenance            | `feature/maintenance`                         | MNT-01–05                    | complete; merged into `develop`                                                               |
| 10 Buying and licenses   | `feature/procurement`, `feature/licenses`     | PRC-01–07, LIC-01–04         | not started                                                                                   |
| 11 Finance               | `feature/finance`, `feature/reports`          | FIN-01–03, DSP-01–02, RPT-03 | not started                                                                                   |
| 12 Operation             | `fix/*`, `hotfix/*`                           | —                            | not started                                                                                   |

## Phase 0 checklist

- [x] `docs: add SRS`
- [x] `docs: add CLAUDE.md, TASKS.md and changelog`
- [x] `docs: add wireframes`
- [ ] Exit: SRS is in the repo as the working specification (draft dated 17 December 2026). Instructor or company sign-off is still open (SRS section 17).

## Open points (do not guess)

From SRS section 17, still to confirm with Finance and the company:

- Approval limits (defaults in BR-09 are the working values until Finance confirms).
- Depreciation periods (defaults in BR-11).
- Asset tag format (working format `CAT-00001`).
- Who fills each role.
- Permission to host data on Neon, Cloudinary and Render.
- Designation kits for onboarding (EMP-01, should-have).

## Phase 1 checklist

- [x] Client, server and shared TypeScript workspaces with strict compiler settings.
- [x] `.env.example` documents local configuration; `.gitignore` excludes `.env` files.
- [x] ESLint, Prettier, Node test runner and health endpoint test.
- [x] Docker Compose PostgreSQL service for local development.
- [x] Pull request CI runs lint, format check, typecheck, tests and build.
- [x] Local app startup and health endpoint verified; local CI commands pass.
- [ ] Exit: protect `main` and `develop` and confirm hosted CI is green. This requires GitHub repository settings.

## Phase 2 checklist

- [x] User, role, person and department schema with initial migration.
- [x] Category, item, asset, stock, location and allocation schema.
- [x] Database constraints, indexes, audit log, and idempotent role seed.
- [x] Constraint tests cover BR-01, BR-02, BR-05 and allocation holder rules.
- [x] Exit: migrations and seed run on an empty PostgreSQL database; local CI checks pass.

## Phase 3 checklist

- [x] Administrator managed accounts, Argon2id passwords, forced password changes, login lockout, and inactivity sessions.
- [x] Role protected routes, secure session cookie, CSRF checks, and immediate session revocation for disabled accounts.
- [x] Transactional audit records, read-only audit access, and database enforcement of audit immutability.
- [x] Login, forced password change, account administration, and audit log screens.
- [x] Exit: integration coverage and all local CI checks pass; merge `feature/auth` into `develop`.

## Phase 4 checklist

- [x] Departments, people, and locations with validation and role-scoped access.
- [x] Categories and items with owner-role controls, custom fields, and deactivate-in-place behavior.
- [x] Private item photo upload with JPG/PNG validation, 5 MB limit, and expiring signed delivery URLs.
- [x] Exit: master-data integration coverage and all local CI checks pass; merge `feature/master-data` into `develop`.

## Phase 5 checklist

- [x] Stock movement APIs for opening, receipt, issue, return, adjustment, and write-off.
- [x] Balance calculation derived from movements only, with negative-balance rejection and adjustment reason rules.
- [x] Reorder-level stock visibility in stock balance views.
- [x] Physical stock count open, entry, compare, and approval workflow.
- [x] Stock workspace screens for balances, movement history, and count review for SA, IT, and ST roles.
- [x] Exit: local build passes for shared, server, and client; branch ready for merge into `develop`.

## Phase 6 checklist

- [x] Asset registration, duplicate protection, status transition service and authenticated asset history/detail routes.
- [x] Printable QR labels and asset register/history UI (AST-04); component install/remove API and audited history.
- [x] Issue, acknowledge, return, transfer, loss report and distinct DH plus IT/ST loss approvals.
- [x] Database protection against double assignment, bulk allocation availability checks and partial returns.
- [x] User-specific “My items” view and overdue date display.
- [x] Asset/allocation tests committed (`7f5d888`).

## Phase 7 checklist

- [x] Shared Zod schemas for imports and reports (`shared/src/import.ts`, `shared/src/reports.ts`).
- [x] Excel import templates and all-or-nothing transactional validation for `people`, `items`, `assets`, and `opening_stock` (IMP-01, AC-05).
- [x] Role-scoped dashboard, holdings by person/department (+ `.xlsx` export), idle assets, movement-based low stock, pending loss approvals, warranty expiries, stock ledger, and asset history APIs (RPT-01, RPT-02).
- [x] Dashboard, Reports, and Import UI workspaces integrated into `client/src/App.tsx`; `AssetWorkspace.tsx` cleaned up.
- [x] Import, reports, and v1.0 API journey tests (`server/test/import.test.mjs`, `server/test/reports.test.mjs`, `server/test/v1-journeys.test.mjs`).
- [x] Daily encrypted PostgreSQL backup workflow (`.github/workflows/backup.yml`).
- [x] User guide (`docs/USER_GUIDE.md`) and updated `CHANGELOG.md`.
- [ ] Exit: run DB-backed integration tests against PostgreSQL, merge PR into `develop`, cut `release/v1.0.0`, deploy, pass user acceptance, and tag `v1.0.0`.

## Phase 8 checklist

- [x] Prisma schema and migration for `requests`, `request_lines`, `approvals`, `notifications`, `designation_kits`, `designation_kit_lines`, and `exit_clearances`.
- [x] Requests & approvals engine with live stock availability, self-approval blocking (`BR-04`), DH → MG routing (`AC-06`), reject/cancel/reassign (`BR-10`), purchase conversion (`REQ-06`), and fulfilment.
- [x] In-app notifications API and unread badge (`NTF-01`).
- [x] Designation kits, onboarding fulfilment tasks (`EMP-01`, `EMP-02`), exit clearance blocking (`EMP-04`, `BR-06`, `AC-08`), PDF 1.4 clearance certificate export, and daily login-disable job (`EMP-05`).
- [x] Client screens for Requests, Notifications, and Onboarding & exit.
- [x] Phase 8 unit and DB integration tests (`server/test/requests.test.mjs`, `server/test/lifecycle.test.mjs`).
- [ ] Exit: run DB-backed integration tests with PostgreSQL, verify UI flows, and merge into `develop`.
