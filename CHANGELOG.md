# Changelog

All notable changes to the Inventory Management System are recorded here.
Format follows [Keep a Changelog](https://keepachangelog.com/). Versions follow the releases in SRS section 13.

## [Unreleased]

### Added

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
