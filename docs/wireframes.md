# IMS wireframes

Screen list from SRS section 12.2. These are layout and field notes for implementation. They do not add requirements.

Shared rules: labelled fields, keyboard access, contrast that stays readable, layouts that work from 360 px wide. Lists are paginated, searchable and filterable (NFR-02, NFR-06, NFR-07). Times display in Asia/Karachi. Money is PKR.

## App shell

Signed-out users see only Login and Change password (forced).

Signed-in shell:

```
+--------------------------------------------------+
| IMS          [search]          name · role   out |
+----------+---------------------------------------+
| Home     |  Page title                 [action] |
| My items |  ----------------------------------- |
| ...      |  content                             |
+----------+---------------------------------------+
```

Below 768 px the sidebar collapses to a menu button. The header keeps the user name, notifications bell (from v1.1) and sign out.

Navigation items appear only when the user's roles allow that area (SRS section 4.1). Every login user is also an Employee, so My items and Requests are always present.

| Nav item | Screen | Roles |
|---|---|---|
| Dashboard | Home | All |
| My items | Holdings | All |
| Notifications | Inbox | All, from v1.1 |
| Categories, Items, Stock | Catalogue | IT, ST (view for roles with V) |
| Assets | Register | IT, ST (view or own-department for others) |
| Requests | New, mine, inbox | All |
| People | People, departments, exit | HR, SA |
| Tickets | Maintenance | IT, ST |
| Buying | Vendors, orders, invoices | PR, FN |
| Licenses | Seats and renewals | IT |
| Admin | Users, settings, import, audit | SA; Auditor sees audit |

## Access

### Login

```
+---------------------------+
| Inventory Management      |
| Email    [____________]   |
| Password [____________]   |
| [ Sign in ]               |
| error text                |
+---------------------------+
```

No public sign-up (AUTH-01). After five failures the form stays disabled until the lock ends and says the account is locked (AUTH-05). A successful login with `must_change_password` goes to Change password and cannot reach other pages (AUTH-03).

### Change password

Fields: current password (hidden on first login and after reset; the temporary password is the current one), new password, confirm new password. New password must be at least 10 characters (AUTH-04). Submit returns the user to the dashboard.

## Home

### Dashboard (v1.0 basic, RPT-01)

Cards, then a short list under each card the user is allowed to see:

- Asset counts by status (in stock, assigned, under repair, lost, retired).
- Idle assets (in stock longer than a simple threshold shown on the card).
- Low stock (balance at or below reorder level).
- Pending approvals (v1.1; hidden until requests exist).
- Expiring warranties and licenses (v1.2 data; card can show warranties from v1.0 asset records).

Department Head, Employee and Auditor see only their own or their department figures where the matrix says O.

### My items (ALC-07)

Table: what, tag or quantity, issued date, due date, acknowledgement, condition.

Row action: Acknowledge, when the allocation is pending and the holder is the signed-in user (ALC-02).

Overdue loans show a flag when `due_at` is in the past and the allocation is still open (ALC-08).

### Notifications (v1.1, NTF-01)

List: message, time, read state. Types: approval needed, assignment, low stock, overdue, expiry. Mark as read. No email.

## Catalogue

### Categories (ITEM-01)

List: name, code, tracking type (asset or quantity), returnable, owner role, depreciation years, active.

Form: those fields plus `has_storage` and a custom-fields editor (name, type, required). Deactivate instead of delete when history exists (ITEM-03). IT edits IT-owned categories; Store edits the rest.

### Items (ITEM-02)

List: name, category, brand, model, unit, reorder level, photo thumbnail, active.

Form: category, name, brand, model, unit, reorder level, photo (JPG or PNG, max 5 MB). Deactivate, do not delete, when the item has stock, assets or allocations.

### Stock

Balance table calculated only from movements (STK-02): item, location, on hand, reorder level, low flag (STK-05).

### Movement form (STK-01)

Fields: item, location, type (opening, receipt, issue, return, adjustment, write-off), quantity, reason (required for adjustment and write-off, STK-04), reference. Submit refuses a result below zero (STK-03).

### Movements list

Filter by item, location, type, date. Columns: when, item, location, type, signed quantity, reason, actor.

### Physical count (STK-06)

1. Open count: location, notes.
2. Enter counted quantities (scan can fill the item later; v1.0 accepts typed tag or item code).
3. Compare: system balance, counted, difference.
4. Approve: a different user than the one who entered the count. Approval posts adjustment movements.

## Assets

### List (AST-01)

Filters: status, category, location, condition, search on tag and serial. Columns: tag, item, serial, status, condition, location, holder, warranty end.

### Register / edit

Fields: item (fixed categories only), tag (`CAT-00001`, unique, never reused), serial (unique within the item), cost, purchase date, warranty end, location, condition, attributes from the category custom fields. New assets start as `in_stock`. Status is not a free dropdown; only the transitions in SRS section 8.1 are offered (AST-03).

### Detail

Header: tag, status, condition, location, warranty, book value placeholder until finance.

Tabs:

- Details
- History: allocations, transfers, repairs, status changes (AST-05)
- Components installed or removed (AST-06)
- Label

Actions that the role allows: Issue, Return, Transfer, Report fault (later), Print label.

### Label (AST-04)

Printable page: QR code linking to the asset URL, tag, item name. Opening that URL while signed out goes to Login, then to the asset. Login is required.

## Allocation

### Issue (ALC-01)

Fields: asset or item plus quantity, holder (person or department, exactly one), due date optional, note. Asset must be `in_stock`. A second open allocation on the same asset is refused (ALC-03, BR-01). Direct issue by IT or Store does not require a request.

Storage devices cannot be issued again until `wiped_at` is set after the last return (BR-07).

### Acknowledge (ALC-02)

Holder with a login: button on My items and on the allocation. People without a login: issuer records "signed confirmation" with a note. Until then the status reads "pending acknowledgement" and the asset stays reserved.

### Return (ALC-04)

Condition, quantity for quantity items, next asset status: in stock, under repair, or retired. Optional wipe confirmation when the category `has_storage` is true.

### Transfer (ALC-05)

New person, note. Closes the current allocation and opens the next one in one action. Both sides are stored.

### Loss or damage (ALC-06)

Note plus approval by the department head and by IT or Store, matching the category owner role.

## Requests (v1.1)

### New request (REQ-01)

Item, quantity, reason. Submit creates status `submitted`.

### My requests

Columns: number, type, item, quantity, status, updated. Cancel is available to the requester before fulfilment (REQ-04).

### Approvals inbox

For Department Head, Finance, Management. Shows available stock (REQ-03). Actions: Approve, Reject (reason required). The requester cannot approve their own request. A department head's own request is assigned to Management (REQ-05, BR-04).

Fulfilment (IT or Store): pick stock or asset, or mark awaiting purchase (REQ-06).

## People

### Departments (ORG-01)

Name (unique), head (a person). List and edit. No hard delete after people or budgets exist.

### People (ORG-02)

Fields: employee code (unique), name, department, designation, type (employee, intern, contractor, support), status, join date, end date. Support staff may have no user account.

### Onboarding (EMP-01, EMP-02)

Kit per designation: list of items and quantities. Starting onboarding creates fulfilment tasks from that kit.

### Exit and clearance (EMP-03 to EMP-05)

HR sets the exit. The page lists held assets, returnable quantities and license seats. Each line is returned, revoked, or approved as lost. Complete stays disabled while any line is open (BR-06). On the exit date the login is disabled even if clearance is open. Clearance PDF when complete.

## Service (v1.1)

### Tickets (MNT-01 to MNT-03)

Report: asset, description, photo. Status path: open, diagnosing, in repair, resolved, closed (MNT-02). Detail shows warranty status, vendor, cost, opened and closed dates. While the holder keeps the asset, the allocation stays open.

### Schedules (MNT-04)

Asset or category, interval, next due date. Daily job creates due work.

Temporary replacement (MNT-05) is a could-have: link a second asset as the loan for the ticket.

## Buying (v1.2)

### Vendors (PRC-01)

Name, contact, phone, email, tax number, active.

### Purchase request (PRC-02)

Lines: item, quantity, estimated cost. Routing uses the settings from BR-09. Any approver may reject with a reason, which ends the request.

### Quotations (PRC-03)

Vendor, amount, file, selected flag, reason for the chosen vendor.

### Purchase order (PRC-04)

Number, vendor, status, lines (item, quantity, unit price), total, PDF export.

### Receive (PRC-05, PRC-06)

Accepted quantity creates assets (fixed items, one tag each) or a stock receipt (quantity items). Rejected quantity is recorded as a return to the vendor. Partial receipt sets `partially_received`.

### Invoice (PRC-07)

Number, amount, date, payment status, PDF file.

## Licenses (v1.2)

List: name, vendor, seats used / total, cost, cycle, owner, expiry (LIC-01). Assign seat picks a person and refuses when seats are full (LIC-02). Reclaim sets `revoked_at`. Keys, if stored, are encrypted; the form never shows a stored key in full after save (LIC-04). Expiry highlights at 60, 30 and 7 days (LIC-03).

## Finance and disposal (v1.2)

### Depreciation (FIN-01, BR-11)

Read-only book value on the asset: straight-line, zero salvage, monthly, starting the month after purchase. Default years: IT 3, furniture 10, other fixed 5, overridable per category.

### Budgets (FIN-02)

Department, year, amount, spent, remaining.

### Disposal (DSP-01, DSP-02, BR-08)

From retired only. Method: sell, donate, scrap. Approval, date, value. Devices with storage need a wipe confirmation before disposal. After disposed, no further status change.

### Reports (RPT-02, RPT-03, FIN-03)

Holdings by person, holdings by department, stock ledger, asset history, spend by period and department (purchase, repair, disposal). Export Excel and CSV. PDF for clearance and purchase orders.

## Admin

### Users (AUTH-01, AUTH-08)

Super Admin only. Create: person, email, temporary password, roles. No public sign-up. Reset password sets `must_change_password` and a temporary password. Disable ends open sessions (AUTH-06). The first Super Admin comes from the seed command, not this screen (AUTH-08).

### Settings

Approval limits (BR-09) and other confirmed company values. Editable by Super Admin only.

### Import (IMP-01)

Choose type: people, items, assets, opening stock. Download template. Upload `.xlsx`. The server validates every row first. If any row fails, nothing is saved and the page lists row numbers and messages.

### Audit log (AUD-01, AUD-02)

Read only. Columns: when, actor, action, entity, entity id. Row expands to before and after JSON. No edit or delete. Auditor and Super Admin.

## Empty, error and conflict states

- Empty lists say what is missing and show the create action when the role may create.
- Validation errors sit on the field (400, `fields`).
- Permission denied is a full-page message (403).
- Conflicts (negative stock, duplicate tag, second allocation, own approval) show the rule message and leave the data unchanged (409).
- Session expired returns the user to Login (401).
