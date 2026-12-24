# Changelog

All notable changes to the Inventory Management System are recorded here.
Format follows [Keep a Changelog](https://keepachangelog.com/). Versions follow the releases in SRS section 13.

## [Unreleased]

### Added

- Phase 9 — Maintenance (`MNT-01–05`): Prisma models & migration, ticket submission & repair logs, preventive maintenance schedules, and the daily maintenance schedule ticket generation job.
- Phase 9 — Client Maintenance workspace (tickets, repairs, schedules, daily runner triggers) and unit tests (`maintenance.test.mjs`).

- Phase 8 — Requests & approvals (`REQ-01–06`, `BR-04`, `BR-10`, `AC-06`): Prisma models & migration, item/purchase requests, DH → MG routing for department heads, live stock availability, self-approval blocking, reject/cancel/reassign, purchase conversion, and fulfilment issuing.
- Phase 8 — In-app notifications (`NTF-01`): `/api/v1/notifications` with unread counts, mark-read, mark-all-read, and event hooks across requests, onboarding, and exit.
- Phase 8 — Onboarding kits & exit clearance (`EMP-01–05`, `BR-06`, `AC-08`): designation kits, onboarding task generation, exit clearance checklist blocking completion while items remain unresolved, pure-Node PDF 1.4 clearance certificate export, and daily `/api/v1/jobs/daily` login disable job.
- Phase 8 — Client workspaces for Requests, Notifications (with unread badge), and Onboarding & exit, plus unit/integration tests (`requests.test.mjs`, `lifecycle.test.mjs`).

## [1.0.0-rc.1] - 2026-12-23

### Added

- Phase 7 — Excel import module (`POST /api/v1/imports/:type`, `GET /api/v1/imports/:type/template`) supporting `people`, `items`, `assets`, and `opening_stock` with `.xlsx` validation, all-or-nothing transactional saves (AC-05), duplicate/tag-registry checks, category ownership checks, and audit logging.
- Phase 7 — Role-scoped reporting APIs under `/api/v1/reports` (dashboard, holdings by person/department with `.xlsx` export, idle assets, movement-based low stock, pending loss approvals, warranty expiries, stock ledger, and asset history).
- Phase 7 — Client Dashboard, Reports, and Import workspaces integrated with role-based navigation.
- Phase 7 — Tests for import templates/validation/atomicity, reports/scoping, and v1.0 end-to-end API journeys.
- Phase 7 — Daily encrypted PostgreSQL backup workflow (`.github/workflows/backup.yml`) and v1.0 user guide (`docs/USER_GUIDE.md`).
- Phase 6 — Asset register, status lifecycle transitions, QR code labels, component history, data wipe tracking, allocations, acknowledgements, partial/full returns, transfers, dual loss approvals, and My items view.
- Stock module: movement APIs (opening, receipt, issue, return, adjustment, write-off), balance calculations derived from movements, negative-balance protection, adjustment/write-off reason rules, reorder alert notifications, and physical stock count workflow.
- Stock workspace screens for balances, movement, counts review and approval for SA, IT, ST roles.
- Department, people, location, category, and item APIs with role-based validation and audit records.
- Master-data screens for organization and catalogue management, including category custom fields and deactivate-in-place controls.
- Authenticated Cloudinary item photo uploads with JPG/PNG content checks, a 5 MB cap, and five-minute signed URLs.
- Administrator managed accounts, Argon2id authentication, forced password changes, 15 minute lockouts, and eight hour idle sessions.
- Role protected user administration and audit views, secure session and CSRF protections, immutable PostgreSQL audit history, and the related screens.
- Authentication and authorization integration coverage for lockouts, access controls, session invalidation, CSRF, and audit immutability.
- PostgreSQL database core with Prisma schema, initial migration, role seed, stock movement locking, and database constraint tests.
- Software requirements specification at `docs/SRS.md` (version 1.0 draft, 17 December 2026).
- Project rules in `CLAUDE.md` and the phase tracker in `TASKS.md`.
- Screen wireframes in `docs/wireframes.md`.
