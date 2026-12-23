import type { Prisma, PrismaClient, AssetStatus } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { writeAuditEntry } from "../../lib/audit.js";
import type { AssetComponentInput, AssetInput, AssetStatusTransition } from "@ims/shared";
import QRCode from "qrcode";
import { env } from "../../config/env.js";

// Allowed transitions per SRS Section 8.1
export const ALLOWED_STATUS_TRANSITIONS: Record<AssetStatus, AssetStatus[]> = {
  IN_STOCK: ["ASSIGNED", "UNDER_REPAIR", "LOST", "RETIRED"],
  ASSIGNED: ["IN_STOCK", "ASSIGNED", "UNDER_REPAIR", "LOST", "RETIRED"],
  UNDER_REPAIR: ["IN_STOCK", "ASSIGNED", "RETIRED"],
  LOST: ["IN_STOCK", "RETIRED"],
  RETIRED: ["DISPOSED"],
  DISPOSED: [],
};

export function isValidTransition(from: AssetStatus, to: AssetStatus): boolean {
  if (from === to) return false;
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export async function changeAssetStatus(database: PrismaClient, actorId: string, id: string, input: AssetStatusTransition) {
  return database.$transaction(async (tx) => {
    const current = await tx.asset.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, "asset_not_found", "Asset not found");
    if (!isValidTransition(current.status, input.status)) {
      throw new HttpError(400, "invalid_asset_transition", `Cannot change asset from ${current.status} to ${input.status}`);
    }
    if (input.status !== current.status && ["LOST", "RETIRED", "DISPOSED"].includes(input.status) && !input.reason?.trim()) {
      throw new HttpError(400, "reason_required", "A reason is required for this status change");
    }
    const updated = await tx.asset.update({
      where: { id },
      data: { status: input.status, ...(input.condition !== undefined ? { condition: input.condition } : {}) },
    });
    await writeAuditEntry(tx, {
      actorId,
      action: "CHANGE_ASSET_STATUS",
      entity: "Asset",
      entityId: id,
      before: JSON.parse(JSON.stringify(current)),
      after: { ...JSON.parse(JSON.stringify(updated)), reason: input.reason?.trim() ?? null },
    });
    return updated;
  });
}

export async function recordAssetWipe(database: PrismaClient, actorId: string, id: string) {
  return database.$transaction(async (tx) => {
    const current = await tx.asset.findUnique({ where: { id }, include: { item: { include: { category: true } } } });
    if (!current) throw new HttpError(404, "asset_not_found", "Asset not found");
    if (!current.item.category.hasStorage) throw new HttpError(400, "wipe_not_applicable", "This asset is not a storage device");
    const wipedAt = new Date();
    const updated = await tx.asset.update({ where: { id }, data: { wipedAt } });
    await writeAuditEntry(tx, { actorId, action: "RECORD_DATA_WIPE", entity: "Asset", entityId: id, before: { wipedAt: current.wipedAt }, after: { wipedAt } });
    return updated;
  });
}

export async function recordAssetComponent(database: PrismaClient, actorId: string, id: string, input: AssetComponentInput) {
  return database.$transaction(async (tx) => {
    const current = await tx.asset.findUnique({ where: { id } });
    if (!current) throw new HttpError(404, "asset_not_found", "Asset not found");
    const attributes = current.attributes && typeof current.attributes === "object" && !Array.isArray(current.attributes)
      ? current.attributes as Record<string, unknown> : {};
    const history = Array.isArray(attributes.componentHistory) ? attributes.componentHistory : [];
    const entry = { ...input, actorId, at: new Date().toISOString() };
    const updated = await tx.asset.update({ where: { id }, data: { attributes: { ...attributes, componentHistory: [...history, entry] } } });
    await writeAuditEntry(tx, { actorId, action: input.action === "INSTALL" ? "INSTALL_ASSET_COMPONENT" : "REMOVE_ASSET_COMPONENT", entity: "Asset", entityId: id, before: { componentHistory: history }, after: { entry } });
    return updated;
  });
}

export async function registerAsset(
  database: PrismaClient,
  actorId: string,
  input: AssetInput
) {
  // Validate unique tag (AST-02)
  const existingByTag = await database.asset.findUnique({
    where: { tag: input.tag },
  });
  if (existingByTag) {
    throw new HttpError(400, "duplicate_asset_tag", `Asset tag ${input.tag} already exists`);
  }

  // Validate unique serial within item (AST-02)
  if (input.serial) {
    const existingBySerial = await database.asset.findFirst({
      where: {
        itemId: input.itemId,
        serial: input.serial,
      },
    });
    if (existingBySerial) {
      throw new HttpError(
        400,
        "duplicate_asset_serial",
        `Asset with serial ${input.serial} already exists for this item`
      );
    }
  }

  return database.$transaction(async (transaction) => {
    const asset = await transaction.asset.create({
      data: {
        itemId: input.itemId,
        tag: input.tag,
        serial: input.serial,
        cost: input.cost,
        purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null,
        warrantyEnd: input.warrantyEnd ? new Date(input.warrantyEnd) : null,
        locationId: input.locationId,
        condition: input.condition,
        status: "IN_STOCK", // Always starts as IN_STOCK when registered
      },
    });

    await writeAuditEntry(transaction, {
      actorId,
      action: "CREATE",
      entity: "Asset",
      entityId: asset.id,
      after: JSON.parse(JSON.stringify(asset)),
    });

    return asset;
  });
}

export async function updateAsset(
  database: PrismaClient,
  actorId: string,
  id: string,
  input: Partial<AssetInput>
) {
  return database.$transaction(async (transaction) => {
    const current = await transaction.asset.findUnique({
      where: { id },
    });
    if (!current) {
      throw new HttpError(404, "asset_not_found", "Asset not found");
    }

    // Verify tag uniqueness if changing
    if (input.tag && input.tag !== current.tag) {
      const existingByTag = await transaction.asset.findUnique({
        where: { tag: input.tag },
      });
      if (existingByTag) {
        throw new HttpError(400, "duplicate_asset_tag", `Asset tag ${input.tag} already exists`);
      }
    }

    // Verify serial uniqueness within item if changing
    if (input.serial && input.serial !== current.serial) {
      const itemId = input.itemId ?? current.itemId;
      const existingBySerial = await transaction.asset.findFirst({
        where: {
          itemId,
          serial: input.serial,
        },
      });
      if (existingBySerial) {
        throw new HttpError(
          400,
          "duplicate_asset_serial",
          `Asset with serial ${input.serial} already exists for this item`
        );
      }
    }


    const updated = await transaction.asset.update({
      where: { id },
      data: {
        ...(input.itemId ? { itemId: input.itemId } : {}),
        ...(input.tag ? { tag: input.tag } : {}),
        ...(input.serial !== undefined ? { serial: input.serial } : {}),
        ...(input.cost !== undefined ? { cost: input.cost } : {}),
        ...(input.purchaseDate !== undefined ? { purchaseDate: input.purchaseDate ? new Date(input.purchaseDate) : null } : {}),
        ...(input.warrantyEnd !== undefined ? { warrantyEnd: input.warrantyEnd ? new Date(input.warrantyEnd) : null } : {}),
        ...(input.locationId !== undefined ? { locationId: input.locationId } : {}),
        ...(input.condition !== undefined ? { condition: input.condition } : {}),
      },
    });

    await writeAuditEntry(transaction, {
      actorId,
      action: "UPDATE",
      entity: "Asset",
      entityId: id,
      before: JSON.parse(JSON.stringify(current)),
      after: JSON.parse(JSON.stringify(updated)),
    });

    return updated;
  });
}

export async function listAssets(
  database: PrismaClient,
  query: { page?: number; limit?: number; search?: string; status?: AssetStatus; itemId?: string; locationId?: string }
) {
  const page = query.page ?? 1;
  const limit = query.limit ?? 20;
  const offset = (page - 1) * limit;

  const where: Prisma.AssetWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.locationId ? { locationId: query.locationId } : {}),
    ...(query.search
      ? {
          OR: [
            { tag: { contains: query.search, mode: "insensitive" } },
            { serial: { contains: query.search, mode: "insensitive" } },
            { condition: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    database.asset.findMany({
      where,
      skip: offset,
      take: limit,
      include: {
        item: {
          select: { id: true, name: true, category: { select: { id: true, name: true } } },
        },
        location: {
          select: { id: true, name: true },
        },
      },
      orderBy: { tag: "asc" },
    }),
    database.asset.count({ where }),
  ]);

  return { items, page, limit, total };
}

export async function getAssetById(database: PrismaClient, id: string) {
  const asset = await database.asset.findUnique({
    where: { id },
    include: {
      item: {
        select: { id: true, name: true, category: { select: { id: true, name: true } } },
      },
      location: {
        select: { id: true, name: true },
      },
    },
  });
  if (!asset) {
    throw new HttpError(404, "asset_not_found", "Asset not found");
  }
  return asset;
}

export async function getAssetHistory(database: PrismaClient, id: string) {
  const allocations = await database.allocation.findMany({
      where: { assetId: id },
      include: {
        person: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  const audits = await database.auditLog.findMany({
    where: { OR: [{ entity: "Asset", entityId: id }, { entity: "Allocation", entityId: { in: allocations.map((row) => row.id) } }] },
    orderBy: { at: "desc" },
  });
  const current = await database.asset.findUnique({ where: { id }, select: { attributes: true } });
  const attributes = current?.attributes && typeof current.attributes === "object" && !Array.isArray(current.attributes)
    ? current.attributes as Record<string, unknown>
    : {};
  const history = Array.isArray(attributes.componentHistory) ? attributes.componentHistory as Array<Record<string, unknown>> : [];
  return { audits, allocations, components: history };
}

export async function generateQrCodeSvg(assetId: string, tag: string, itemName?: string | null): Promise<string> {
  const baseUrl = env.APP_URL.replace(/\/$/, "");
  const link = `${baseUrl}/assets/${encodeURIComponent(assetId)}`;
  const qr = await QRCode.toString(link, { type: "svg", errorCorrectionLevel: "M", margin: 2, width: 256 });
  const [, widthText, heightText] = qr.match(/viewBox="0 0 (\d+) (\d+)"/) ?? [];
  const width = Number(widthText ?? 41);
  const height = Number(heightText ?? 41);
  const content = qr.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "");
  const safeTag = tag.replace(/[&<>']/g, "");
  const safeItem = itemName ? itemName.replace(/[&<>']/g, "") : null;
  let labelText = `<text x="${width / 2}" y="${height + 5}" font-family="monospace" font-size="3.2" text-anchor="middle">${safeTag}</text>`;
  if (safeItem) {
    labelText += `<text x="${width / 2}" y="${height + 9}" font-family="monospace" font-size="3" text-anchor="middle">${safeItem}</text>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height + 11}" width="256" height="300" role="img" aria-label="QR label for ${safeTag}">${content}${labelText}</svg>`;
}

