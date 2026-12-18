# 1. How to use this document

This SRS is the single source of truth for building the Inventory Management System (IMS). It is written so that a developer or an AI coding agent can build the system from it.

## 1.1 Instructions for the AI coding agent

1. Read this whole document before writing code. Then create `CLAUDE.md` from Appendix A.
2. Work on one phase at a time, in the order of Section 14. Do not start the next phase until the developer approves the current one.
3. Before each phase, list the requirement IDs you will implement and the files you will create or change.
4. Implement only what is listed. Do not add features, change the stack or refactor unrelated code.
5. A requirement is done only when its behaviour works and a test proves it.
6. Never commit or push to `main`. Never claim a test passed without running it.
7. If this document is unclear or contradicts itself, stop and ask. Do not guess.

Priority: **M** = must have, **S** = should have, **C** = could have. "Shall" marks a mandatory behaviour. Business rules (BR) in Section 7 override any other wording.

# 2. Introduction

## 2.1 Purpose and scope
A web application for a software house with 300+ employees, one office and one store, to manage fixed assets, consumables, components and digital licenses from request to disposal. There are no existing records; the system starts from an initial stock count.

**In scope:** users and roles, departments, item master, stock, asset register, requests and approvals, allocation and returns, onboarding and exit, maintenance, procurement, licenses, finance (cost, depreciation, budgets), disposal, reports, notifications, audit log, Excel import.

**Out of scope for now:** multiple offices or currencies, accounting software integration, payroll, native mobile apps, Microsoft or Google sign-in, email alerts, AI features (planned for v2.0).

## 2.2 Business problems

| Problem | How the system solves it |
|---|---|
| No record of what the company owns | Asset register and stock ledger |
| Unknown who holds a device | Allocation with employee acknowledgement |
| Equipment missed at exit | Clearance checklist that blocks completion |
| Stationery runs out | Reorder levels and alerts |
| Duplicate purchases | Stock check shown during approval |
| Missed warranties and renewals | Expiry reminders |
| No asset value or department cost | Depreciation and spend reports |

## 2.3 Definitions

| Term | Meaning |
|---|---|
| Item | A catalogue entry, for example "Dell Latitude 5450" or "A4 paper" |
| Asset | One physical unit of a fixed item, with its own tag |
| Fixed | Returnable and tracked per unit |
| Consumable | Used up and tracked by quantity |
| Component | Quantity-tracked part that may be installed into an asset |
| Person | Anyone who can hold items, with or without a login |
| Allocation | A record that a person or department holds something |

## 2.4 Assumptions

- About 1,500 tagged assets and 200 consumable items.
- One currency (PKR) and one time zone (Asia/Karachi). Times are stored in UTC.
- Single developer, no fixed deadline.
- Only free hosting plans are used.
- Depreciation periods and approval limits are configurable and must be confirmed by Finance.

# 3. System overview

```dot
digraph { rankdir=LR; node [shape=box style="rounded,filled" fillcolor="#eaf1fb"];
 emp [label="Employee"]; staff [label="IT / Store / HR\nProcurement / Finance"]; mgmt [label="Dept Head\nManagement / Auditor"];
 ims [label="Inventory\nManagement System" fillcolor="#cfe0f7"];
 files [label="File storage\n(Cloudinary)"]; db [label="PostgreSQL\n(Neon)" shape=cylinder];
 cron [label="GitHub Actions\nschedules"];
 emp->ims [label="request, return"]; staff->ims [label="operate"]; mgmt->ims [label="approve, review"];
 ims->db; ims->files; cron->ims [label="daily jobs"]; }
```

## 3.1 Inventory types

| Type | Examples | Tracking | Returned |
|---|---|---|---|
| Fixed asset | Laptop, monitor, phone, chair, AC, UPS, router | Per unit: tag, serial, QR | Yes |
| Consumable | Stationery, toner, batteries, cleaning supplies | Quantity | No |
| Component / accessory | RAM, SSD, charger, mouse, headset, cable | Quantity; category sets returnable flag | Depends |
| Digital license | Software, SaaS seat, cloud plan, domain, SSL | Seats and expiry | Seat reclaimed |

# 4. Users, roles and permissions

| Role | Code | Responsibility |
|---|---|---|
| Super Admin | SA | Settings, users, roles, all data |
| IT Admin | IT | IT assets, components, licenses, maintenance |
| Store Officer | ST | Stock, non-IT assets, issue and return, counts |
| HR | HR | People, onboarding, exit |
| Department Head | DH | Department approvals and holdings |
| Procurement | PR | Vendors, quotations, purchase orders |
| Finance | FN | Invoices, depreciation, budgets, approvals |
| Management | MG | Top-level approvals, dashboards |
| Employee | EM | Own items, requests, fault reports |
| Auditor | AU | Read only, plus physical verification entries |

A user may hold several roles; permissions are the union. Every login user is also an EM. Interns and contractors are people with an end date. Support staff may be people without a login.

## 4.1 Permission matrix
F = create, edit, view. A = approve. V = view. O = own or own department only. Blank = no access.

| Area | SA | IT | ST | HR | DH | PR | FN | MG | EM | AU |
|---|---|---|---|---|---|---|---|---|---|---|
| Users and settings | F | | | | | | | | | |
| People and departments | F | V | V | F | O | | V | V | | V |
| Item master | F | F | F | | V | V | V | V | V | V |
| Stock | F | F | F | | V | V | V | V | | V |
| Assets | F | F | F | V | O | V | V | V | O | V |
| Requests | F | F | F | F | A/O | V | A | A | O | V |
| Allocation and return | F | F | F | V | O | | | V | O | V |
| Procurement | F | V | V | | A/O | F | A | A | | V |
| Maintenance | F | F | F | | O | V | V | V | O | V |
| Licenses | F | F | | | O | V | V | V | O | V |
| Finance and budgets | F | | | | O | V | F | V | | V |
| Audit log | V | | | | | | | | | V |

ST manages non-IT categories and IT manages IT categories; each category has an `owner_role`.

## 4.2 Main use cases

```dot
digraph { rankdir=LR; node [shape=ellipse style=filled fillcolor="#f3f6fa"]; 
 EM [shape=box]; Approver [shape=box label="DH / FN / MG"]; Ops [shape=box label="IT / ST"]; HR [shape=box]; PR [shape=box];
 EM->{"Request item" "Acknowledge" "Return item" "Report fault"};
 Approver->{"Approve request"};
 Ops->{"Issue item" "Manage stock" "Repair asset" "Physical count"};
 HR->{"Onboard" "Start exit"};
 PR->{"Raise purchase order" "Receive goods"}; }
```

# 5. Functional requirements

Each row is testable. Release numbers refer to Section 13.

## 5.1 Authentication (AUTH), v1.0

| ID | The system shall | Pri |
|---|---|---|
| AUTH-01 | let SA create accounts with email, temporary password and roles; no public sign-up | M |
| AUTH-02 | sign users in with email and password and sign them out | M |
| AUTH-03 | force a password change at first login and after an admin reset | M |
| AUTH-04 | require passwords of 10+ characters and store them with Argon2id | M |
| AUTH-05 | lock an account for 15 minutes after 5 failed attempts | M |
| AUTH-06 | end sessions after 8 hours of inactivity, and immediately when an account is disabled | M |
| AUTH-07 | enforce permissions on the server for every endpoint | M |
| AUTH-08 | create the first SA through a seed command using environment variables | M |

## 5.2 Organisation and item master (ORG, ITEM), v1.0

| ID | The system shall | Pri |
|---|---|---|
| ORG-01 | manage departments, each with a head | M |
| ORG-02 | manage people: employee code, name, department, designation, type, joining and end date, status | M |
| ORG-03 | manage locations (floor, room, store) | M |
| ITEM-01 | manage categories with tracking type, returnable flag, owner role, depreciation years and custom fields | M |
| ITEM-02 | manage items with name, category, brand, model, unit, reorder level and photo | M |
| ITEM-03 | deactivate, not delete, records that have history | M |

## 5.3 Stock (STK), v1.0

| ID | The system shall | Pri |
|---|---|---|
| STK-01 | record movements: opening, receipt, issue, return, adjustment, write-off | M |
| STK-02 | calculate balance only from movements | M |
| STK-03 | reject any movement that would make a balance negative, including concurrent ones | M |
| STK-04 | require a reason for adjustments and write-offs | M |
| STK-05 | alert when balance is at or below the reorder level | M |
| STK-06 | run physical counts: open, enter or scan, compare, approve differences | S |

## 5.4 Assets (AST), v1.0

| ID | The system shall | Pri |
|---|---|---|
| AST-01 | register each fixed unit with a unique tag (format `CAT-00001`), serial, cost, purchase date, warranty end, location, condition | M |
| AST-02 | reject duplicate tags and duplicate serials within an item | M |
| AST-03 | allow only the status changes in Section 8.1 | M |
| AST-04 | generate printable QR labels and open the asset page on scan (login required) | M |
| AST-05 | show full history: allocations, transfers, repairs, status changes | M |
| AST-06 | record components installed into or removed from an asset | S |

## 5.5 Allocation and returns (ALC), v1.0

| ID | The system shall | Pri |
|---|---|---|
| ALC-01 | issue an asset or quantity to a person or department | M |
| ALC-02 | ask a login user to acknowledge receipt; for others the issuer records a signed confirmation | M |
| ALC-03 | prevent more than one active allocation per asset | M |
| ALC-04 | record returns with condition and set the asset to in stock, under repair or retired | M |
| ALC-05 | transfer an asset between people with both sides recorded | M |
| ALC-06 | record loss or damage with a note and approval by DH and IT or ST | M |
| ALC-07 | give each user a "My items" page | M |
| ALC-08 | show expected return dates and flag overdue loans | S |

## 5.6 Requests and approvals (REQ), v1.1

| ID | The system shall | Pri |
|---|---|---|
| REQ-01 | let employees request an item, quantity and reason | M |
| REQ-02 | route item requests to DH, then to IT or ST for fulfilment | M |
| REQ-03 | show available stock to the approver and fulfiller | M |
| REQ-04 | allow approve, reject (reason required) and cancel by requester before fulfilment | M |
| REQ-05 | never let a user approve their own request; a DH's own request goes to MG | M |
| REQ-06 | convert an unavailable item into a purchase request | S |

## 5.7 Onboarding and exit (EMP), v1.1

| ID | The system shall | Pri |
|---|---|---|
| EMP-01 | define a standard item kit per designation | S |
| EMP-02 | create fulfilment tasks from the kit when HR onboards a person | S |
| EMP-03 | on exit, list all held assets, returnable quantities and license seats | M |
| EMP-04 | block clearance until every line is returned, revoked or approved as lost | M |
| EMP-05 | disable the login on the exit date and produce a clearance PDF | M |

## 5.8 Maintenance (MNT), v1.1

| ID | The system shall | Pri |
|---|---|---|
| MNT-01 | let holders report a fault with description and photo | M |
| MNT-02 | track ticket: open, diagnosing, in repair, resolved, closed | M |
| MNT-03 | show warranty status and record vendor, cost and dates | M |
| MNT-04 | schedule preventive maintenance (AC, UPS, servers) | S |
| MNT-05 | issue and track a temporary replacement | C |

## 5.9 Procurement (PRC), v1.2

| ID | The system shall | Pri |
|---|---|---|
| PRC-01 | manage vendors and contacts | M |
| PRC-02 | create purchase requests with estimated cost, routed by the limits in BR-09 | M |
| PRC-03 | record quotations and the reason for the chosen vendor | S |
| PRC-04 | create numbered purchase orders with PDF export | M |
| PRC-05 | receive goods fully or partially and create stock movements or assets automatically | M |
| PRC-06 | record rejected goods and returns to vendor | S |
| PRC-07 | attach invoices and track payment status | M |

## 5.10 Licenses (LIC), disposal (DSP), finance (FIN), v1.2

| ID | The system shall | Pri |
|---|---|---|
| LIC-01 | manage licenses with vendor, seats, cost, cycle, owner and expiry | M |
| LIC-02 | assign and reclaim seats without exceeding the total | M |
| LIC-03 | alert 60, 30 and 7 days before expiry (also for warranties) | M |
| LIC-04 | never store license keys or passwords in plain text; encrypt keys if stored | M |
| DSP-01 | retire and dispose assets (sell, donate, scrap) with approval, date and value | M |
| DSP-02 | require a data-wipe confirmation for devices with storage before reuse or disposal | M |
| FIN-01 | calculate straight-line depreciation and current book value | M |
| FIN-02 | set yearly department budgets and compare with spend | S |
| FIN-03 | report purchase, repair and disposal amounts by period and department | M |

## 5.11 Reports, notifications, audit, import

| ID | The system shall | Pri | Rel |
|---|---|---|---|
| RPT-01 | show role-based dashboards: counts, idle assets, low stock, pending approvals, expiries | M | v1.0 basic |
| RPT-02 | report holdings by person and department, stock ledger, asset history | M | v1.0 |
| RPT-03 | export reports to Excel and CSV; PDF for clearance and purchase orders | M | v1.1+ |
| NTF-01 | show in-app notifications for approvals, assignments, low stock, overdue and expiry | M | v1.1 |
| AUD-01 | log who did what, when, with old and new values, for every change | M | v1.0 |
| AUD-02 | make the audit log read only | M | v1.0 |
| IMP-01 | import people, items, assets and opening stock from Excel templates, validating all rows before saving and listing errors | M | v1.0 |

# 6. Non-functional requirements

| ID | Requirement |
|---|---|
| NFR-01 | Performance: list pages respond within 2 seconds with 5,000 assets, excluding free-tier cold start |
| NFR-02 | All lists are paginated, searchable and filterable |
| NFR-03 | Security: HTTPS, HttpOnly Secure SameSite=Lax session cookie, CSRF protection, input validation with Zod, rate limiting on login |
| NFR-04 | Uploads: JPG, PNG, PDF only, maximum 5 MB, type checked on the server |
| NFR-05 | Secrets only in environment variables; `.env` is never committed |
| NFR-06 | Responsive from 360 px wide; current Chrome, Edge, Firefox, Safari |
| NFR-07 | Accessibility: labelled fields, keyboard use, sufficient contrast |
| NFR-08 | Daily encrypted database export; restore tested before each release |
| NFR-09 | TypeScript strict mode; business logic in services, not in route handlers or UI |
| NFR-10 | Clear user-facing errors; server errors logged without secrets or passwords |

# 7. Business rules

| ID | Rule |
|---|---|
| BR-01 | An asset has at most one active allocation (enforced by a database constraint) |
| BR-02 | Stock balance never goes below zero (transaction with row lock) |
| BR-03 | History is never deleted; corrections are new entries |
| BR-04 | Nobody approves their own request |
| BR-05 | Asset tags are never reused |
| BR-06 | Exit clearance cannot complete with unresolved lines |
| BR-07 | Devices with storage need a recorded wipe before reassignment or disposal |
| BR-08 | A disposed asset cannot change again |
| BR-09 | Purchase approval: up to PKR 25,000: DH. Above 25,000 up to 200,000: DH then FN. Above 200,000: DH, FN, then MG. Limits are settings |
| BR-10 | If an approver is absent or is the requester, SA may reassign; the reassignment is logged |
| BR-11 | Depreciation: monthly, straight-line, zero salvage, from the month after purchase. IT 3 years, furniture 10, other fixed 5 |
| BR-12 | Low-value consumables issued from stock need no purchase approval |

# 8. State diagrams

## 8.1 Asset

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 in_stock->assigned [label="issue"]; assigned->in_stock [label="return OK"];
 assigned->assigned [label="transfer"];
 in_stock->under_repair; assigned->under_repair [label="fault"];
 under_repair->in_stock; under_repair->assigned [label="back to holder"];
 assigned->lost; in_stock->lost; lost->in_stock [label="found"];
 in_stock->retired; under_repair->retired; lost->retired; retired->disposed [label="approved"]; }
```

A new asset starts as `in_stock` on receipt. Items on order exist only as purchase order lines. While a repair ticket keeps the holder, the allocation stays open.

## 8.2 Item request

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 submitted->approved; submitted->rejected; submitted->cancelled;
 approved->fulfilled; approved->awaiting_purchase [label="no stock"]; approved->cancelled;
 awaiting_purchase->approved [label="goods received"]; }
```

## 8.3 Purchase request and order

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 draft->pending_approval->approved->ordered->partially_received->received->closed;
 ordered->received; pending_approval->rejected; draft->cancelled; }
```

# 9. Workflows

## 9.1 Purchase

```dot
digraph { node [shape=box style=rounded];
 a [label="Purchase request"]; s [label="Stock available?" shape=diamond]; i [label="Issue from store"];
 h [label="DH approval"]; f [label="Amount > 25,000?" shape=diamond]; fn [label="Finance approval"];
 m [label="Amount > 200,000?" shape=diamond]; mg [label="Management approval"];
 po [label="Quotations and PO"]; r [label="Receive and inspect"]; reg [label="Create assets / stock"]; inv [label="Invoice and payment"];
 a->s; s->i [label="yes"]; s->h [label="no"]; h->f; f->fn [label="yes"]; f->po [label="no"];
 fn->m; m->mg [label="yes"]; m->po [label="no"]; mg->po; po->r->reg->inv; }
```

Any approver may reject with a reason, which ends the request.

## 9.2 Allocation

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 "Employee requests"->"DH approves"->"IT/ST picks item"->"Issue recorded"->"Employee acknowledges"->"Shown in My items"; }
```

Until acknowledged, the allocation shows as "pending acknowledgement" but the asset is already reserved. Direct issue by IT or ST skips the request.

## 9.3 Return and exit

```dot
digraph { node [shape=box style=rounded];
 x [label="HR starts exit"]; l [label="System lists items and seats"]; c [label="Each line" shape=diamond];
 r [label="Return and inspect"]; v [label="Revoke seat"]; lo [label="Report lost + approval"];
 all [label="All lines resolved?" shape=diamond]; done [label="Clearance PDF\nlogin disabled"];
 x->l->c; c->r [label="asset"]; c->v [label="license"]; c->lo [label="missing"]; {r v lo}->all; all->done [label="yes"]; all->c [label="no"]; }
```

The login is disabled on the exit date even if clearance is still pending.

## 9.4 Maintenance

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 "Fault reported"->"IT/ST triage"->"Warranty check"->"Repair (in house or vendor)"->"Cost recorded"->"Return to holder or retire"; }
```

## 9.5 Stock count

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 "Open count"->"Enter / scan"->"Compare with system"->"Explain differences"->"Approve"->"Adjustment movements"; }
```

The approver must not be the person who entered the count.

## 9.6 Sequence: issuing an asset

| Step | From | To | Action |
|---|---|---|---|
| 1 | IT | Web app | Select person and asset |
| 2 | Web app | API | POST /allocations |
| 3 | API | API | Check permission and validate |
| 4 | API | Database | Transaction: lock asset, check in_stock, insert allocation, set assigned, write audit log |
| 5 | API | Database | Create notification |
| 6 | Employee | API | POST /allocations/{id}/acknowledge |

# 10. Architecture

## 10.1 Technology stack (fixed)

| Layer | Choice |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS, React Router, TanStack Query, React Hook Form, Zod |
| Backend | Node.js (current LTS), Express, TypeScript, Zod |
| Database | PostgreSQL on Neon, Prisma ORM and migrations |
| Auth | Email and password, Argon2id, server-side sessions stored in PostgreSQL |
| Files | Cloudinary free plan, private uploads with signed links |
| Tests | Vitest, Supertest, Playwright |
| CI and jobs | GitHub Actions |
| Hosting | One Render free web service: Express serves the API and the built React app |

One web service keeps the app and API on the same address, so session cookies work without cross-site problems. If Cloudinary blocks PDF delivery, enable it in the account's security settings.

## 10.2 Component diagram

```dot
digraph { rankdir=TB; node [shape=box style="rounded,filled" fillcolor="#eaf1fb"];
 browser [label="Browser: React app"];
 subgraph cluster_api { label="Render web service"; routes [label="Routes + auth middleware"]; services [label="Services (business rules)"]; prisma [label="Prisma"]; static [label="Static files"]; }
 db [label="Neon PostgreSQL" shape=cylinder]; files [label="Cloudinary"]; gh [label="GitHub Actions"];
 browser->static; browser->routes [label="/api/v1"]; routes->services->prisma->db; services->files; gh->routes [label="job endpoint (secret)"]; }
```

## 10.3 Folder structure

```
ims/
  client/src/{components,features,layouts,pages,lib}
  server/src/{config,middleware,lib}
  server/src/modules/<name>/{routes,controller,service,schema,test}
  server/prisma/{schema.prisma,migrations,seed.ts}
  shared/            shared Zod schemas and types
  e2e/               Playwright tests
  docs/SRS.md
  CLAUDE.md  TASKS.md  CHANGELOG.md  docker-compose.yml  .env.example
```

## 10.4 Environment variables

| Name | Purpose |
|---|---|
| DATABASE_URL, DIRECT_URL | Pooled and direct Neon connections |
| SESSION_SECRET | Signs session cookies |
| CLOUDINARY_URL | File storage |
| JOB_SECRET | Protects scheduled job endpoints |
| SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD | First Super Admin |
| NODE_ENV, APP_URL | Runtime settings |

# 11. Data model

## 11.1 ER diagram: people, items and allocation

```dot
digraph { rankdir=LR; node [shape=box style=filled fillcolor="#f3f6fa"]; edge [arrowhead=crow arrowtail=none];
 Department->Person; Person->User [arrowhead=none label="0..1"]; User->UserRole; Role->UserRole;
 Category->Item; Item->Asset; Item->StockMovement; Location->Asset; Location->StockMovement;
 Asset->Allocation; Person->Allocation; Item->Allocation; User->AuditLog; User->Notification; }
```

## 11.2 ER diagram: purchasing, service and licenses

```dot
digraph { rankdir=LR; node [shape=box style=filled fillcolor="#f3f6fa"]; edge [arrowhead=crow];
 Person->Request; Request->RequestLine; Request->Approval; Vendor->PurchaseOrder; Request->PurchaseOrder;
 PurchaseOrder->PurchaseOrderLine; PurchaseOrder->GoodsReceipt; GoodsReceipt->Asset; PurchaseOrder->Invoice;
 Asset->MaintenanceTicket; Vendor->MaintenanceTicket; Vendor->License; License->LicenseSeat; Person->LicenseSeat; Department->Budget; }
```

## 11.3 Data dictionary

All tables have `id` (UUID), `created_at`, `updated_at`. Money is decimal(14,2). Quantities are integers.

| Entity | Key fields |
|---|---|
| Person | employee_code (unique), name, department_id, designation, type, status, join_date, end_date |
| User | person_id (unique), email (unique), password_hash, status, must_change_password, failed_attempts, locked_until |
| Department | name (unique), head_person_id |
| Location | name, type (floor, room, store), parent_id |
| Category | name, code, tracking_type (asset, quantity), returnable, has_storage, owner_role, depreciation_years, custom_fields (JSON) |
| Item | category_id, name, brand, model, unit, reorder_level, is_active |
| Asset | item_id, tag (unique), serial, status, condition, location_id, cost, purchase_date, warranty_end, wiped_at, attributes (JSON) |
| StockMovement | item_id, location_id, type, quantity (signed), reason, reference_type, reference_id, actor_id |
| Allocation | asset_id or item_id + quantity, person_id or department_id, issued_at, issued_by, acknowledged_at, due_at, returned_at, returned_quantity, return_condition |
| Request, RequestLine | number, type (item, purchase, loss, disposal), requester_id, status, reason; item_id, quantity, estimated_cost |
| Approval | request_id, step, role, approver_id, decision, comment, decided_at |
| Vendor | name, contact, phone, email, tax_number, is_active |
| PurchaseOrder, Line | number (unique), vendor_id, status, total; item_id, quantity, unit_price, received_quantity |
| GoodsReceipt | order_id, received_at, received_by, accepted and rejected quantities |
| Invoice | order_id, number, amount, date, payment_status, file_url |
| MaintenanceTicket | asset_id, reported_by, status, description, vendor_id, cost, opened_at, closed_at |
| License, LicenseSeat | name, vendor_id, seats, cost, cycle, expires_at, owner_id; person_id, assigned_at, revoked_at |
| Budget | department_id, year, amount |
| AuditLog | actor_id, action, entity, entity_id, before (JSON), after (JSON), at |

Constraints: partial unique index on Allocation(asset_id) where returned_at is null; check constraints for positive amounts and exactly one holder; indexes on tag, serial, status, person_id and item_id.

# 12. API and screens

## 12.1 API conventions
Base path `/api/v1`. JSON. Errors: `{ "error": { "code", "message", "fields" } }`. Status codes: 200, 201, 400, 401, 403, 404, 409 (rule conflict), 429. Lists accept `page`, `limit` (max 100), `search`, `sort` and filters.

| Resource | Endpoints |
|---|---|
| Auth | POST /auth/login, /auth/logout, /auth/change-password; GET /auth/me |
| Users | GET, POST, PATCH /users; POST /users/{id}/reset-password |
| Master data | CRUD /departments, /people, /locations, /categories, /items |
| Stock | GET /stock, /stock/movements; POST /stock/movements; POST /stock/counts, /stock/counts/{id}/approve |
| Assets | GET, POST, PATCH /assets; GET /assets/{id}/history, /assets/{id}/label |
| Allocations | GET, POST /allocations; POST /allocations/{id}/acknowledge, /return, /transfer |
| Requests | GET, POST /requests; POST /requests/{id}/approve, /reject, /cancel, /fulfil |
| Exit | POST /people/{id}/onboard, /people/{id}/exit; GET /people/{id}/clearance |
| Maintenance | GET, POST, PATCH /tickets |
| Procurement | CRUD /vendors, /purchase-orders; POST /purchase-orders/{id}/receive, /invoices |
| Licenses | CRUD /licenses; POST /licenses/{id}/seats; DELETE /licenses/{id}/seats/{seatId} |
| Other | GET /reports/{name}, /notifications, /audit; POST /imports/{type}, /jobs/daily, /files |

## 12.2 Screens

| Screen group | Screens | Users |
|---|---|---|
| Access | Login, change password | All |
| Home | Dashboard, notifications, my items | All |
| Catalogue | Categories, items, stock, movements, counts | IT, ST |
| Assets | List, detail, label print, allocate, return | IT, ST |
| Requests | New, my requests, approvals inbox | All |
| People | People, departments, onboarding, clearance | HR, SA |
| Service | Tickets, schedules | IT, ST |
| Buying | Vendors, orders, receiving, invoices | PR, FN |
| Licenses | List, seats, renewals | IT |
| Admin | Users, settings, import, audit log | SA, AU |

# 13. Release plan

```dot
digraph { rankdir=LR; node [shape=box style="rounded,filled" fillcolor="#eaf1fb"];
 "v1.0\nCore tracking"->"v1.1\nRequests, exit,\nmaintenance"->"v1.2\nBuying, licenses,\nfinance"->"v2.0\nAI features"; }
```

| Release | Phases | Contents |
|---|---|---|
| v1.0 | 0 to 7 | Auth, master data, stock, assets, allocation, audit, basic reports, import |
| v1.1 | 8, 9 | Requests, notifications, onboarding, exit, maintenance |
| v1.2 | 10, 11 | Procurement, licenses, disposal, finance, reports |
| v2.0 | later | Invoice reading, demand forecasting, repair or replace advice |

# 14. Phase-wise development and Git

## 14.1 Branching

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 develop; phase1 [label="phase 1 branch"]; phaseN [label="next phase branch"];
 release [label="release/v*"]; main; hot [label="hotfix/*"];
 develop->phase1 [label="branch"]; phase1->phaseN [label="next phase; carry prior work"];
 phaseN->develop [label="PR + CI; merge after all phases complete"];
 develop->release; release->main [label="PR + tag"];
 release->develop [label="merge fixes"]; main->hot; hot->main [label="PR"]; hot->develop [label="PR"]; }
```

Phase branches are stacked in phase order: each new phase branch starts from the previous phase branch and includes its completed work. Open or update pull requests for review and CI as needed, but do not merge phase branches into `develop` until every planned phase is complete and approved. Then merge the phase branches into `develop` in phase order.

Commit format: `type(scope): message` with types feat, fix, test, docs, chore, ci, refactor.

## 14.2 One-time repository setup

```
git init
git add README.md .gitignore
git commit -m "chore: initial commit"
git branch -M main
git remote add origin <repo-url>
git push -u origin main
git checkout -b develop
git push -u origin develop
```

## 14.3 Routine for every phase branch

```
git checkout <previous-phase-branch>  # use develop for the first phase branch
git checkout -b <branch>
# implement one step, run tests
git add <changed files>
git commit -m "<message from the phase table>"
git push -u origin <branch>     # push after every commit
# open/update a pull request for review and CI; keep phase branches unmerged
# after every phase is complete, merge phase branches into develop in order
```

## 14.4 Phases
Each phase lists its branch, commits in order, requirements and exit check.

### Phase 0: Planning. Branch `docs/planning`. Requirements: none
1. `docs: add SRS`
2. `docs: add CLAUDE.md, TASKS.md and changelog`
3. `docs: add wireframes`

Exit: SRS approved by the instructor or company.

### Phase 1: Setup. Branch `chore/project-setup`. NFR-05, 09
1. `chore: scaffold client, server and shared packages`
2. `chore: add linting, formatting, test tools and env example`
3. `chore: add docker compose for local PostgreSQL`
4. `ci: run lint, typecheck, test and build on pull requests`

Exit: app starts locally, health endpoint answers, CI green. Protect `main` and `develop`.

### Phase 2: Database core. Branch `feature/database-core`. BR-01, 02, 05
1. `feat(db): add user, role, person and department schema`
2. `feat(db): add category, item, asset, stock and allocation schema`
3. `feat(db): add constraints, indexes, audit log and seed`
4. `test(db): verify constraints`

Exit: migrations and seed run on an empty database.

### Phase 3: Access. Branch `feature/auth`. AUTH-01 to 08, AUD-01, 02
1. `feat(auth): add login, sessions and lockout`
2. `feat(auth): add role permissions middleware`
3. `feat(audit): record changes`
4. `feat(ui): add login, layout and user management`
5. `test(auth): cover permissions and lockout`

Exit: each role can reach only what Section 4.1 allows.

### Phase 4: Master data. Branch `feature/master-data`. ORG, ITEM
1. `feat(org): add departments, people and locations`
2. `feat(items): add categories and items`
3. `feat(files): add secure uploads`
4. `test(master-data): cover validation`

Exit: real company structure can be entered.

### Phase 5: Stock. Branch `feature/stock`. STK-01 to 06
1. `feat(stock): add ledger and balances`
2. `feat(stock): add reorder levels and counts`
3. `feat(ui): add stock screens`
4. `test(stock): cover negative and concurrent issue`

Exit: balances equal movement totals.

### Phase 6: Assets and allocation. Branches `feature/assets`, then `feature/allocation`. AST, ALC
1. `feat(assets): add register and status rules`
2. `feat(assets): add QR labels and history`
3. `feat(allocation): add issue and acknowledgement`
4. `feat(allocation): add return, transfer and loss`
5. `feat(ui): add my items`
6. `test(allocation): prevent double assignment`

Exit: an item can be traced from stock to person and back.

### Phase 7: Import and release. Branches `feature/data-import`, `release/v1.0.0`. IMP-01, RPT-01, 02
1. `feat(import): add Excel templates and validation`
2. `feat(reports): add basic dashboard and holdings`
3. `test(e2e): cover v1.0 journeys`
4. `ci: add database backup workflow`
5. `docs: add user guide and release notes`

Exit: deployed, user acceptance passed, tag `v1.0.0`.

### Phase 8: Requests and lifecycle. Branches `feature/requests`, `feature/onboarding-exit`. REQ, EMP, NTF
1. `feat(requests): add requests and approval engine`
2. `feat(notifications): add in-app notifications`
3. `feat(onboarding): add kits and tasks`
4. `feat(exit): add clearance and PDF`
5. `test: cover self-approval and clearance rules`

Exit: joining and leaving work fully in the system.

### Phase 9: Maintenance. Branch `feature/maintenance`. MNT
1. `feat(maintenance): add tickets and repair history`
2. `feat(maintenance): add schedules and daily job`
3. `test(maintenance): cover status changes`

Exit: tests pass, release and tag `v1.1.0`.

### Phase 10: Buying and licenses. Branches `feature/procurement`, `feature/licenses`. PRC, LIC
1. `feat(procurement): add vendors and purchase approvals`
2. `feat(procurement): add orders and receiving`
3. `feat(procurement): add invoices`
4. `feat(licenses): add seats and expiry alerts`
5. `test: cover limits, partial receipt and seat limits`

Exit: receiving goods creates stock or assets.

### Phase 11: Finance. Branches `feature/finance`, `feature/reports`. FIN, DSP, RPT-03
1. `feat(finance): add depreciation and budgets`
2. `feat(disposal): add approval and wipe check`
3. `feat(reports): add reports and exports`
4. `test(finance): verify calculations`

Exit: Finance confirms sample figures; tag `v1.2.0`.

### Phase 12: Operation. Branches `fix/*`, `hotfix/*`
Monitor logs, test restores, update dependencies, collect feedback. Commits use `fix:` or `chore:`.

# 15. Testing

| Level | Tool | Covers |
|---|---|---|
| Unit | Vitest | Business rules, depreciation, approval routing |
| Integration | Vitest, Supertest, test PostgreSQL | Endpoints, permissions, transactions |
| End to end | Playwright | Main journeys in a browser |
| Security | Tests and checklist | Access by role, injection, uploads, dependency audit |
| Acceptance | Company users | Criteria below |

Target at least 80% line coverage for service code. CI blocks merging on any failure.

## 15.1 Acceptance criteria

| ID | Given / when / then |
|---|---|
| AC-01 | Given 5 wrong passwords, when the correct one is tried within 15 minutes, then login is refused |
| AC-02 | Given an EM session, when calling POST /assets, then 403 |
| AC-03 | Given stock of 5, when two users issue 4 at once, then one succeeds and one gets 409 |
| AC-04 | Given an assigned asset, when issued again, then 409 and no change |
| AC-05 | Given an import file with one bad row, when uploaded, then nothing is saved and the row is reported |
| AC-06 | Given a DH's own request, when the DH tries to approve it, then refused and routed to MG |
| AC-07 | Given a 25,000 purchase, then only DH approves; 25,001 also needs FN; 200,001 also needs MG |
| AC-08 | Given an exit with one laptop not returned, when completing clearance, then blocked |
| AC-09 | Given a laptop returned without a wipe record, when reissued, then blocked |
| AC-10 | Given a license with all seats used, when assigning another, then refused |
| AC-11 | Given an IT asset costing 36,000, after 12 full months then book value is 24,000 |
| AC-12 | Given a disabled user with an open session, when making a request, then 401 |

## 15.2 Traceability

| Requirements | Phase | Verified by |
|---|---|---|
| AUTH, AUD | 3 | AC-01, 02, 12 |
| ORG, ITEM, STK | 4, 5 | AC-03 |
| AST, ALC | 6 | AC-04 |
| IMP, RPT | 7, 11 | AC-05 |
| REQ, EMP | 8 | AC-06, 08 |
| PRC, LIC | 10 | AC-07, 10 |
| FIN, DSP | 11 | AC-09, 11 |

BR-07 is also enforced from Phase 6: reissue of a storage device requires `wiped_at` after its last return. MNT is verified by status-change tests in Phase 9.

# 16. Deployment

```dot
digraph { rankdir=LR; node [shape=box style=rounded];
 "PR"->"CI: lint, test, build"->"Merge to main"->"Render auto deploy"->"prisma migrate deploy"->"App start"->"Smoke test"; }
```

1. Create a Neon project; copy pooled and direct connection strings.
2. Create a Cloudinary account.
3. Create a Render free web service from the repository, branch `main`.
4. Build: `npm ci --include=dev && npm run build`. Start: `npm run db:deploy && npm start`.
5. Set the environment variables in Section 10.4. Health check path: `/api/v1/health`.
6. Run the seed once from the developer machine against production.
7. Add GitHub Actions schedules: daily job call, and daily `pg_dump` encrypted and stored privately for 30 days.
8. Smoke test: login, create item, issue, return.

**Rollback:** redeploy the previous Render deploy. Migrations must be backward compatible; restore from export only if data is damaged.

## 16.1 Free plan limits

| Limit | Effect and handling |
|---|---|
| Render web service sleeps after 15 idle minutes | First visit is slow; accepted |
| Render local files are not kept | Use Cloudinary |
| Render free blocks SMTP ports 25, 465, 587 | In-app alerts only |
| Neon free storage is 1 GB and compute is limited per month | Monitor usage; keep files out of the database |
| No uptime guarantee | Inform the company before daily reliance |

Plan limits change; check the providers' current terms before go-live.

# 17. Risks and open points

| Risk | Mitigation |
|---|---|
| Initial data entry is large | Import templates, count by department |
| Users do not acknowledge items | Reminders and pending list |
| Single developer | Small phases, documentation, tests |
| Scope is large | Release v1.0 first |
| Free hosting fails or changes | Daily exports, Docker setup to move |
| Forgotten passwords | SA reset flow |

**To confirm:** approval limits, depreciation periods, asset tag format, who fills each role, data hosting permission, designation kits.

# Appendix A: CLAUDE.md starter

```
# IMS project rules
Source of truth: docs/SRS.md. Current phase: 0 (update in TASKS.md).
Stack: React+Vite+TS+Tailwind, Express+TS, Prisma, PostgreSQL. Do not change it.
- One phase and one branch at a time; wait for approval between phases.
- State requirement IDs and files before coding.
- Business rules live in services; validate input with Zod; check permissions on the server.
- Stock and allocation changes use database transactions.
- Every change writes an audit log entry. Never hard delete records with history.
- Run lint, typecheck and tests before each commit. Never say tests passed unless run.
- Use the commit messages in SRS section 14. Never push to main. No force push.
- Never commit secrets. Ask when requirements are unclear.
- After each task report: done, files changed, tests run, issues, next step.
```

First prompt to give the agent: "Read docs/SRS.md fully. Summarise your understanding, list any unclear points, and plan Phase 1. Do not write code until I approve."
