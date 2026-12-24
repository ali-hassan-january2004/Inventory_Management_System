import {
  importAssetRowSchema,
  importItemRowSchema,
  importOpeningStockRowSchema,
  importPersonRowSchema,
  type ImportRowError,
  type ImportType,
} from "@ims/shared";
import * as xlsx from "xlsx";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";

export type ImportOutcome =
  | {
      ok: true;
      type: ImportType;
      importedCount: number;
    }
  | {
      ok: false;
      type: ImportType;
      importedCount: 0;
      errors: ImportRowError[];
    };

type NormalizedRow = Record<string, unknown>;

const TEMPLATE_CONFIG: Record<
  ImportType,
  {
    sheetName: string;
    fileName: string;
    headers: string[];
    requiredHeaders: string[];
    sampleRows: Array<Record<string, string | number>>;
  }
> = {
  people: {
    sheetName: "People",
    fileName: "people_import_template.xlsx",
    headers: [
      "Employee Code",
      "Name",
      "Department",
      "Designation",
      "Type",
      "Status",
      "Join Date",
      "End Date",
    ],
    requiredHeaders: ["Employee Code", "Name"],
    sampleRows: [
      {
        "Employee Code": "EMP-0101",
        Name: "Ayesha Khan",
        Department: "Engineering",
        Designation: "Software Engineer",
        Type: "EMPLOYEE",
        Status: "ACTIVE",
        "Join Date": "2026-01-15",
        "End Date": "",
      },
      {
        "Employee Code": "INT-0012",
        Name: "Bilal Ahmed",
        Department: "Engineering",
        Designation: "AI Intern",
        Type: "INTERN",
        Status: "ACTIVE",
        "Join Date": "2026-06-01",
        "End Date": "2026-12-31",
      },
    ],
  },
  items: {
    sheetName: "Items",
    fileName: "items_import_template.xlsx",
    headers: [
      "Category Code",
      "Name",
      "Brand",
      "Model",
      "Unit",
      "Reorder Level",
    ],
    requiredHeaders: ["Category Code", "Name"],
    sampleRows: [
      {
        "Category Code": "LAP",
        Name: "Dell Latitude 5450",
        Brand: "Dell",
        Model: "Latitude 5450",
        Unit: "each",
        "Reorder Level": 2,
      },
      {
        "Category Code": "STN",
        Name: "A4 Copy Paper",
        Brand: "Double A",
        Model: "80gsm",
        Unit: "ream",
        "Reorder Level": 10,
      },
    ],
  },
  assets: {
    sheetName: "Assets",
    fileName: "assets_import_template.xlsx",
    headers: [
      "Tag",
      "Item",
      "Serial",
      "Location",
      "Cost",
      "Purchase Date",
      "Warranty End",
      "Condition",
    ],
    requiredHeaders: ["Tag", "Item"],
    sampleRows: [
      {
        Tag: "LAP-00001",
        Item: "Dell Latitude 5450",
        Serial: "DL5450-001",
        Location: "Main Store",
        Cost: 245000,
        "Purchase Date": "2026-02-10",
        "Warranty End": "2029-02-10",
        Condition: "New",
      },
    ],
  },
  opening_stock: {
    sheetName: "OpeningStock",
    fileName: "opening_stock_import_template.xlsx",
    headers: ["Item", "Location", "Quantity", "Reason"],
    requiredHeaders: ["Item", "Location", "Quantity"],
    sampleRows: [
      {
        Item: "A4 Copy Paper",
        Location: "Main Store",
        Quantity: 50,
        Reason: "Initial physical count",
      },
    ],
  },
};

export function getImportTemplateMeta(type: ImportType) {
  return TEMPLATE_CONFIG[type];
}

export function isXlsxBuffer(buffer: Buffer): boolean {
  if (buffer.length < 4) return false;
  return (
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    buffer[2] === 0x03 &&
    buffer[3] === 0x04
  );
}

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function optionalString(value: unknown): string | undefined {
  if (value === null || value === undefined) return undefined;
  const text = String(value).trim();
  return text.length > 0 ? text : undefined;
}

function parseOptionalDate(value: unknown): string | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number" && Number.isFinite(value)) {
    const parsed = xlsx.SSF.parse_date_code(value);
    if (!parsed) return String(value);
    const year = String(parsed.y).padStart(4, "0");
    const month = String(parsed.m).padStart(2, "0");
    const day = String(parsed.d).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }
  const text = String(value).trim();
  if (!text) return undefined;
  return text;
}

function parseOptionalNumber(value: unknown): number | undefined {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "number") return value;
  const cleaned = String(value).trim().replace(/,/g, "");
  if (!cleaned) return undefined;
  return Number(cleaned);
}

function zodMessages(issues: Array<{ path: PropertyKey[]; message: string }>) {
  return issues.map((issue) => {
    const path = issue.path.map(String).join(".");
    return path ? `${path}: ${issue.message}` : issue.message;
  });
}

export function parseImportSheet(
  buffer: Buffer,
  type: ImportType,
): { rows: Array<{ rowNum: number; data: NormalizedRow }>; error?: string } {
  if (!isXlsxBuffer(buffer)) {
    return {
      rows: [],
      error: "Upload a valid Excel .xlsx workbook",
    };
  }

  let workbook: xlsx.WorkBook;
  try {
    workbook = xlsx.read(buffer, { type: "buffer", cellDates: false });
  } catch {
    return {
      rows: [],
      error: "The Excel file could not be read",
    };
  }

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return { rows: [], error: "The Excel workbook contains no sheets" };
  }
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) {
    return { rows: [], error: "The first worksheet could not be read" };
  }

  const rawMatrix = xlsx.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    blankrows: false,
  });

  if (rawMatrix.length === 0) {
    return { rows: [], error: "The worksheet is empty" };
  }

  const headerRow = rawMatrix[0];
  if (!Array.isArray(headerRow)) {
    return { rows: [], error: "Missing header row in the first worksheet" };
  }

  const normalizedHeaders = headerRow.map((cell) =>
    normalizeHeader(String(cell ?? "")),
  );
  const config = TEMPLATE_CONFIG[type];
  const missingHeaders = config.requiredHeaders.filter(
    (required) => !normalizedHeaders.includes(normalizeHeader(required)),
  );
  if (missingHeaders.length > 0) {
    return {
      rows: [],
      error: `Missing required column(s): ${missingHeaders.join(", ")}`,
    };
  }

  const rows: Array<{ rowNum: number; data: NormalizedRow }> = [];
  for (let i = 1; i < rawMatrix.length; i++) {
    const rawRow = rawMatrix[i];
    if (!Array.isArray(rawRow)) continue;
    const isBlank = rawRow.every(
      (cell) =>
        cell === null || cell === undefined || String(cell).trim() === "",
    );
    if (isBlank) continue;

    const record: NormalizedRow = {};
    for (let col = 0; col < normalizedHeaders.length; col++) {
      const key = normalizedHeaders[col];
      if (!key) continue;
      record[key] = rawRow[col];
    }
    rows.push({ rowNum: i + 1, data: record });
  }

  if (rows.length === 0) {
    return { rows: [], error: "The worksheet contains no data rows" };
  }

  return { rows };
}

export function generateImportTemplate(type: ImportType): Buffer {
  const config = TEMPLATE_CONFIG[type];
  const worksheet = xlsx.utils.json_to_sheet(config.sampleRows, {
    header: config.headers,
  });
  const workbook = xlsx.utils.book_new();
  xlsx.utils.book_append_sheet(workbook, worksheet, config.sheetName);
  return xlsx.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

function canManageOwnerRole(actorRoles: string[], ownerRoleCode: string) {
  return actorRoles.includes("SA") || actorRoles.includes(ownerRoleCode);
}

export async function importFromExcel(
  db: PrismaClient,
  type: ImportType,
  buffer: Buffer,
  actorId: string,
  actorRoles: string[],
): Promise<ImportOutcome> {
  const parsed = parseImportSheet(buffer, type);
  if (parsed.error) {
    throw new HttpError(400, "invalid_excel", parsed.error);
  }

  return db.$transaction(async (tx) => {
    if (type === "people") {
      return importPeople(tx, parsed.rows, actorId);
    }
    if (type === "items") {
      return importItems(tx, parsed.rows, actorId, actorRoles);
    }
    if (type === "assets") {
      return importAssets(tx, parsed.rows, actorId, actorRoles);
    }
    return importOpeningStock(tx, parsed.rows, actorId, actorRoles);
  });
}

type TxClient = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

async function importPeople(
  tx: TxClient,
  rows: Array<{ rowNum: number; data: NormalizedRow }>,
  actorId: string,
): Promise<ImportOutcome> {
  const [departments, existingPeople] = await Promise.all([
    tx.department.findMany({ select: { id: true, name: true } }),
    tx.person.findMany({ select: { employeeCode: true } }),
  ]);

  const deptByName = new Map(
    departments.map((dept) => [dept.name.trim().toLowerCase(), dept.id]),
  );
  const existingCodes = new Set(
    existingPeople.map((person) => person.employeeCode.trim().toLowerCase()),
  );
  const seenCodes = new Set<string>();

  const errors: ImportRowError[] = [];
  const validRows: Array<{
    employeeCode: string;
    name: string;
    departmentId: string | null;
    designation: string | null;
    type: "EMPLOYEE" | "INTERN" | "CONTRACTOR" | "SUPPORT";
    status: "ACTIVE" | "INACTIVE";
    joinDate: Date | null;
    endDate: Date | null;
  }> = [];

  for (const { rowNum, data } of rows) {
    const rawType = optionalString(data["type"])?.toUpperCase();
    const rawStatus = optionalString(data["status"])?.toUpperCase();
    const result = importPersonRowSchema.safeParse({
      employeeCode: optionalString(data["employee code"]) ?? "",
      name: optionalString(data["name"]) ?? "",
      department: optionalString(data["department"]),
      designation: optionalString(data["designation"]),
      type: rawType ?? "EMPLOYEE",
      status: rawStatus ?? "ACTIVE",
      joinDate: parseOptionalDate(data["join date"]),
      endDate: parseOptionalDate(data["end date"]),
    });

    const rowErrors: string[] = [];
    if (!result.success) {
      rowErrors.push(...zodMessages(result.error.issues));
    } else {
      const value = result.data;
      const codeKey = value.employeeCode.toLowerCase();
      if (existingCodes.has(codeKey)) {
        rowErrors.push(`Employee code '${value.employeeCode}' already exists`);
      } else if (seenCodes.has(codeKey)) {
        rowErrors.push(
          `Duplicate employee code '${value.employeeCode}' in file`,
        );
      } else {
        seenCodes.add(codeKey);
      }

      let departmentId: string | null = null;
      if (value.department) {
        const matched = deptByName.get(value.department.toLowerCase());
        if (!matched) {
          rowErrors.push(`Department '${value.department}' was not found`);
        } else {
          departmentId = matched;
        }
      }

      if (rowErrors.length === 0) {
        validRows.push({
          employeeCode: value.employeeCode,
          name: value.name,
          departmentId,
          designation: value.designation ?? null,
          type: value.type,
          status: value.status,
          joinDate: value.joinDate ? new Date(value.joinDate) : null,
          endDate: value.endDate ? new Date(value.endDate) : null,
        });
      }
    }

    if (rowErrors.length > 0) {
      errors.push({ row: rowNum, errors: rowErrors });
    }
  }

  if (errors.length > 0) {
    return { ok: false, type: "people", importedCount: 0, errors };
  }

  for (const row of validRows) {
    const person = await tx.person.create({ data: row });
    await writeAuditEntry(tx, {
      actorId,
      action: "person.imported",
      entity: "Person",
      entityId: person.id,
      after: {
        employeeCode: person.employeeCode,
        name: person.name,
        departmentId: person.departmentId,
        type: person.type,
        status: person.status,
      },
    });
  }

  return { ok: true, type: "people", importedCount: validRows.length };
}

async function importItems(
  tx: TxClient,
  rows: Array<{ rowNum: number; data: NormalizedRow }>,
  actorId: string,
  actorRoles: string[],
): Promise<ImportOutcome> {
  const [categories, existingItems] = await Promise.all([
    tx.category.findMany({
      include: { ownerRole: { select: { code: true } } },
    }),
    tx.item.findMany({ select: { categoryId: true, name: true } }),
  ]);

  const catByCode = new Map(
    categories.map((cat) => [cat.code.trim().toLowerCase(), cat]),
  );
  const existingKeys = new Set(
    existingItems.map(
      (item) => `${item.categoryId}:${item.name.trim().toLowerCase()}`,
    ),
  );
  const seenKeys = new Set<string>();

  const errors: ImportRowError[] = [];
  const validRows: Array<{
    categoryId: string;
    name: string;
    brand: string | null;
    model: string | null;
    unit: string;
    reorderLevel: number;
  }> = [];

  for (const { rowNum, data } of rows) {
    const result = importItemRowSchema.safeParse({
      categoryCode: optionalString(data["category code"]) ?? "",
      name: optionalString(data["name"]) ?? "",
      brand: optionalString(data["brand"]),
      model: optionalString(data["model"]),
      unit: optionalString(data["unit"]) ?? "each",
      reorderLevel: parseOptionalNumber(data["reorder level"]) ?? 0,
    });

    const rowErrors: string[] = [];
    if (!result.success) {
      rowErrors.push(...zodMessages(result.error.issues));
    } else {
      const value = result.data;
      const category = catByCode.get(value.categoryCode.toLowerCase());
      if (!category) {
        rowErrors.push(`Category code '${value.categoryCode}' was not found`);
      } else {
        if (!canManageOwnerRole(actorRoles, category.ownerRole.code)) {
          rowErrors.push(
            `You do not have permission to import items in category '${category.code}' (${category.ownerRole.code}-owned)`,
          );
        }
        const key = `${category.id}:${value.name.toLowerCase()}`;
        if (existingKeys.has(key)) {
          rowErrors.push(
            `Item '${value.name}' already exists in category '${category.code}'`,
          );
        } else if (seenKeys.has(key)) {
          rowErrors.push(
            `Duplicate item '${value.name}' in category '${category.code}' in file`,
          );
        } else {
          seenKeys.add(key);
        }

        if (rowErrors.length === 0) {
          validRows.push({
            categoryId: category.id,
            name: value.name,
            brand: value.brand ?? null,
            model: value.model ?? null,
            unit: value.unit,
            reorderLevel: value.reorderLevel,
          });
        }
      }
    }

    if (rowErrors.length > 0) {
      errors.push({ row: rowNum, errors: rowErrors });
    }
  }

  if (errors.length > 0) {
    return { ok: false, type: "items", importedCount: 0, errors };
  }

  for (const row of validRows) {
    const item = await tx.item.create({ data: row });
    await writeAuditEntry(tx, {
      actorId,
      action: "item.imported",
      entity: "Item",
      entityId: item.id,
      after: {
        categoryId: item.categoryId,
        name: item.name,
        brand: item.brand,
        model: item.model,
        unit: item.unit,
        reorderLevel: item.reorderLevel,
      },
    });
  }

  return { ok: true, type: "items", importedCount: validRows.length };
}

async function importAssets(
  tx: TxClient,
  rows: Array<{ rowNum: number; data: NormalizedRow }>,
  actorId: string,
  actorRoles: string[],
): Promise<ImportOutcome> {
  const [items, locations, existingAssets, registeredTags] = await Promise.all([
    tx.item.findMany({
      include: {
        category: { include: { ownerRole: { select: { code: true } } } },
      },
    }),
    tx.location.findMany({ select: { id: true, name: true } }),
    tx.asset.findMany({ select: { tag: true, itemId: true, serial: true } }),
    tx.assetTagRegistry.findMany({ select: { tag: true } }),
  ]);

  const itemByName = new Map(
    items.map((item) => [item.name.trim().toLowerCase(), item]),
  );
  const locationByName = new Map(
    locations.map((loc) => [loc.name.trim().toLowerCase(), loc.id]),
  );
  const usedTags = new Set([
    ...existingAssets.map((asset) => asset.tag.trim().toUpperCase()),
    ...registeredTags.map((entry) => entry.tag.trim().toUpperCase()),
  ]);
  const existingSerials = new Set(
    existingAssets
      .filter((asset) => Boolean(asset.serial))
      .map((asset) => `${asset.itemId}:${asset.serial!.trim().toLowerCase()}`),
  );
  const seenTags = new Set<string>();
  const seenSerials = new Set<string>();

  const errors: ImportRowError[] = [];
  const validRows: Array<{
    tag: string;
    itemId: string;
    serial: string | null;
    locationId: string | null;
    cost: number | null;
    purchaseDate: Date | null;
    warrantyEnd: Date | null;
    condition: string | null;
  }> = [];

  for (const { rowNum, data } of rows) {
    const result = importAssetRowSchema.safeParse({
      tag: optionalString(data["tag"]) ?? "",
      itemName: optionalString(data["item"]) ?? "",
      serial: optionalString(data["serial"]),
      locationName: optionalString(data["location"]),
      cost: parseOptionalNumber(data["cost"]),
      purchaseDate: parseOptionalDate(data["purchase date"]),
      warrantyEnd: parseOptionalDate(data["warranty end"]),
      condition: optionalString(data["condition"]),
    });

    const rowErrors: string[] = [];
    if (!result.success) {
      rowErrors.push(...zodMessages(result.error.issues));
    } else {
      const value = result.data;
      if (usedTags.has(value.tag)) {
        rowErrors.push(
          `Asset tag '${value.tag}' already exists or was previously used`,
        );
      } else if (seenTags.has(value.tag)) {
        rowErrors.push(`Duplicate asset tag '${value.tag}' in file`);
      } else {
        seenTags.add(value.tag);
      }

      const item = itemByName.get(value.itemName.toLowerCase());
      if (!item) {
        rowErrors.push(`Item '${value.itemName}' was not found`);
      } else {
        if (item.category.trackingType !== "ASSET") {
          rowErrors.push(
            `Item '${item.name}' is quantity-tracked and cannot be imported as a fixed asset`,
          );
        }
        if (!canManageOwnerRole(actorRoles, item.category.ownerRole.code)) {
          rowErrors.push(
            `You do not have permission to import assets for '${item.name}' (${item.category.ownerRole.code}-owned)`,
          );
        }
        if (value.serial) {
          const serialKey = `${item.id}:${value.serial.toLowerCase()}`;
          if (existingSerials.has(serialKey)) {
            rowErrors.push(
              `Serial '${value.serial}' already exists for item '${item.name}'`,
            );
          } else if (seenSerials.has(serialKey)) {
            rowErrors.push(
              `Duplicate serial '${value.serial}' for item '${item.name}' in file`,
            );
          } else {
            seenSerials.add(serialKey);
          }
        }
      }

      let locationId: string | null = null;
      if (value.locationName) {
        const matched = locationByName.get(value.locationName.toLowerCase());
        if (!matched) {
          rowErrors.push(`Location '${value.locationName}' was not found`);
        } else {
          locationId = matched;
        }
      }

      if (item && rowErrors.length === 0) {
        validRows.push({
          tag: value.tag,
          itemId: item.id,
          serial: value.serial ?? null,
          locationId,
          cost: value.cost ?? null,
          purchaseDate: value.purchaseDate
            ? new Date(value.purchaseDate)
            : null,
          warrantyEnd: value.warrantyEnd ? new Date(value.warrantyEnd) : null,
          condition: value.condition ?? null,
        });
      }
    }

    if (rowErrors.length > 0) {
      errors.push({ row: rowNum, errors: rowErrors });
    }
  }

  if (errors.length > 0) {
    return { ok: false, type: "assets", importedCount: 0, errors };
  }

  for (const row of validRows) {
    const asset = await tx.asset.create({
      data: {
        ...row,
        status: "IN_STOCK",
      },
    });
    await writeAuditEntry(tx, {
      actorId,
      action: "asset.imported",
      entity: "Asset",
      entityId: asset.id,
      after: {
        tag: asset.tag,
        itemId: asset.itemId,
        serial: asset.serial,
        locationId: asset.locationId,
        status: asset.status,
      },
    });
  }

  return { ok: true, type: "assets", importedCount: validRows.length };
}

async function importOpeningStock(
  tx: TxClient,
  rows: Array<{ rowNum: number; data: NormalizedRow }>,
  actorId: string,
  actorRoles: string[],
): Promise<ImportOutcome> {
  const [items, locations] = await Promise.all([
    tx.item.findMany({
      include: {
        category: { include: { ownerRole: { select: { code: true } } } },
      },
    }),
    tx.location.findMany({ select: { id: true, name: true } }),
  ]);

  const itemByName = new Map(
    items.map((item) => [item.name.trim().toLowerCase(), item]),
  );
  const locationByName = new Map(
    locations.map((loc) => [loc.name.trim().toLowerCase(), loc]),
  );
  const seenPairs = new Set<string>();

  const errors: ImportRowError[] = [];
  const validRows: Array<{
    itemId: string;
    locationId: string;
    quantity: number;
    reason: string;
  }> = [];

  for (const { rowNum, data } of rows) {
    const result = importOpeningStockRowSchema.safeParse({
      itemName: optionalString(data["item"]) ?? "",
      locationName: optionalString(data["location"]) ?? "",
      quantity: parseOptionalNumber(data["quantity"]),
      reason: optionalString(data["reason"]),
    });

    const rowErrors: string[] = [];
    if (!result.success) {
      rowErrors.push(...zodMessages(result.error.issues));
    } else {
      const value = result.data;
      const item = itemByName.get(value.itemName.toLowerCase());
      if (!item) {
        rowErrors.push(`Item '${value.itemName}' was not found`);
      } else {
        if (item.category.trackingType !== "QUANTITY") {
          rowErrors.push(
            `Item '${item.name}' is asset-tracked; import it using the assets template`,
          );
        }
        if (!canManageOwnerRole(actorRoles, item.category.ownerRole.code)) {
          rowErrors.push(
            `You do not have permission to import stock for '${item.name}' (${item.category.ownerRole.code}-owned)`,
          );
        }
      }

      const location = locationByName.get(value.locationName.toLowerCase());
      if (!location) {
        rowErrors.push(`Location '${value.locationName}' was not found`);
      }

      if (item && location) {
        const pairKey = `${item.id}:${location.id}`;
        if (seenPairs.has(pairKey)) {
          rowErrors.push(
            `Duplicate opening stock row for '${item.name}' at '${location.name}'`,
          );
        } else {
          seenPairs.add(pairKey);
        }
      }

      if (item && location && rowErrors.length === 0) {
        validRows.push({
          itemId: item.id,
          locationId: location.id,
          quantity: value.quantity,
          reason: value.reason ?? "Initial opening stock import",
        });
      }
    }

    if (rowErrors.length > 0) {
      errors.push({ row: rowNum, errors: rowErrors });
    }
  }

  if (errors.length > 0) {
    return { ok: false, type: "opening_stock", importedCount: 0, errors };
  }

  for (const row of validRows) {
    await tx.$executeRaw`
      INSERT INTO stock_locks (id, item_id, location_id, created_at, updated_at)
      VALUES (gen_random_uuid(), ${row.itemId}::uuid, ${row.locationId}::uuid, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT (item_id, location_id) DO NOTHING
    `;
    await tx.$queryRaw`
      SELECT id
      FROM stock_locks
      WHERE item_id = ${row.itemId}::uuid AND location_id = ${row.locationId}::uuid
      FOR UPDATE
    `;

    const current = await tx.stockMovement.aggregate({
      where: { itemId: row.itemId, locationId: row.locationId },
      _sum: { quantity: true },
    });
    const balance = (current._sum.quantity ?? 0) + row.quantity;

    const movement = await tx.stockMovement.create({
      data: {
        itemId: row.itemId,
        locationId: row.locationId,
        type: "OPENING",
        quantity: row.quantity,
        reason: row.reason,
        referenceType: "import",
        actorId,
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "stock_movement.created",
      entity: "stock_movement",
      entityId: movement.id,
      after: {
        itemId: row.itemId,
        locationId: row.locationId,
        type: "OPENING",
        quantity: row.quantity,
        reason: row.reason,
        referenceType: "import",
        balance,
      },
    });
  }

  return { ok: true, type: "opening_stock", importedCount: validRows.length };
}
