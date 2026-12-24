# Inventory Management System (IMS) — v1.0 User Guide

This guide covers the v1.0 core tracking release of IMS.

## 1. Roles at a glance

| Role            | Code | Main capabilities                                                     |
| --------------- | ---- | --------------------------------------------------------------------- |
| Super Admin     | SA   | Users, settings, full data access, imports, reports, audit log        |
| IT Admin        | IT   | IT categories/items, stock, assets, allocations, reports, imports     |
| Store Officer   | ST   | Non-IT categories/items, stock, assets, allocations, reports, imports |
| HR              | HR   | People and departments, people import                                 |
| Department Head | DH   | Department-scoped holdings, stock view, loss approvals                |
| Procurement     | PR   | Read-only catalogue, stock, and asset views                           |
| Finance         | FN   | Read-only catalogue, stock, asset values, and reports                 |
| Management      | MG   | Organisation-wide dashboard, holdings, and approvals                  |
| Employee        | EM   | My items, acknowledgement, personal dashboard and holdings            |
| Auditor         | AU   | Read-only access to all operational views and audit log               |

Every signed-in user can also use **My items** and acknowledge assigned items.

## 2. Signing in and changing your password

1. Open the IMS web application and sign in with your company email and temporary password.
2. On first sign-in (or after an admin password reset), you must set a new password of at least 10 characters.
3. After 5 failed login attempts, the account is locked for 15 minutes.
4. Sessions expire after 8 hours of inactivity, and immediately when an administrator disables an account.

## 3. Initial setup order

Before importing or issuing equipment, complete setup in this order:

1. **Departments** (Master data) — create all departments first.
2. **Locations** (Master data) — add floors, rooms, and stores.
3. **Categories** (Master data) — configure `ASSET` vs `QUANTITY` tracking, `returnable`, `hasStorage`, and owner role (`IT` or `ST`).
4. **People**, **Items**, **Assets**, and **Opening stock** — enter manually in Master data / Assets / Stock, or bulk load through **Import data**.

## 4. Bulk Excel import (`Import data`)

IMS supports `.xlsx` imports (max 5 MB) for:

- **People** (`SA`, `HR`) — Employee Code, Name, Department, Designation, Type, Status, Join Date, End Date
- **Items** (`SA`, `IT`, `ST`) — Category Code, Name, Brand, Model, Unit, Reorder Level
- **Assets** (`SA`, `IT`, `ST`) — Tag (`CAT-00001`), Item, Serial, Location, Cost, Purchase Date, Warranty End, Condition
- **Opening stock** (`SA`, `IT`, `ST`) — Item, Location, Quantity, Reason

Always download the matching `.xlsx` template first. When you upload a file, IMS validates **every row** before writing anything to the database. If any row has an error, **zero rows are saved** and the page lists each Excel row number with its exact issues.

## 5. Stock and physical counts (`Stock`)

- Balances are calculated solely from recorded movements (`OPENING`, `RECEIPT`, `ISSUE`, `RETURN`, `ADJUSTMENT`, `WRITE_OFF`).
- Any movement that would drop a balance below zero is rejected.
- `ADJUSTMENT` and `WRITE_OFF` movements require a written reason.
- Items at or below their reorder level are flagged on the dashboard and Low stock report.
- Physical counts must be approved by a different user than the one who entered the count.

## 6. Fixed assets and QR labels (`Assets`)

- Each unit has a permanent unique tag in `CAT-00001` format (tags are never reused).
- Serial numbers must be unique within an item.
- Status transitions follow the lifecycle rules in SRS Section 8.1 (`IN_STOCK` → `ASSIGNED` → `UNDER_REPAIR` / `LOST` / `RETIRED` → `DISPOSED`).
- Use **Print label** to print a QR code that opens `/assets/<id>` (sign-in required).
- Storage devices require a recorded data wipe after their last return before being reissued.

## 7. Issue, acknowledge, return, transfer, and loss (`Issue and return` / `My items`)

- **Issue** an asset or quantity to a person or department. An asset can only have one active allocation.
- **Acknowledge** assigned items from **My items**.
- **Return** with condition and next asset status (`IN_STOCK`, `UNDER_REPAIR`, or `RETIRED`). Partial returns are supported for quantity allocations.
- **Transfer** moves an active asset allocation from one holder to another in one step.
- **Loss or damage** requires a note plus separate Department Head and IT/Store approvals.

## 8. Dashboard, reports, and exports (`Dashboard` / `Reports`)

- **Dashboard** shows role-scoped asset counts by status, total value (when permitted), idle assets, low stock alerts, pending acknowledgements, pending loss approvals, and upcoming warranty expiries.
- **Reports** provides:
  - Holdings by person (with `.xlsx` export)
  - Holdings by department (with `.xlsx` export)
  - Stock ledger (filterable by type and search)
  - Low stock
  - Idle assets (configurable day threshold)
  - Warranty expiries (configurable day window)
  - Asset history lookup by UUID

## 9. Audit log (`Audit log`)

Super Admins and Auditors can inspect the read-only, immutable audit log showing actor, timestamp, action, entity, and before/after values.

## 10. Database backups and recovery

The scheduled GitHub Actions workflow `.github/workflows/backup.yml` runs daily at 02:00 UTC, compresses and AES-256 encrypts a `pg_dump` snapshot, and retains it for 30 days as a workflow artifact.

To decrypt a backup file locally:

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -in ims-YYYYMMDDTHHMMSSZ.sql.gz.enc -out ims.sql.gz -pass env:BACKUP_ENCRYPTION_KEY
gunzip ims.sql.gz
```
