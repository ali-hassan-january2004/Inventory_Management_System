import type { PrismaClient, AssetStatus } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { writeAuditEntry } from "../../lib/audit.js";
import type { AssetInput, AssetUpdateInput } from "@ims/shared";

// Allowed transitions per SRS Section 8.1
export const ALLOWED_STATUS_TRANSITIONS: Record<AssetStatus, AssetStatus[]> = {
  IN_STOCK: ["ASSIGNED", "UNDER_REPAIR", "LOST", "RETIRED", "DISPOSED"],
  ASSIGNED: ["IN_STOCK", "ASSIGNED", "UNDER_REPAIR", "LOST", "RETIRED", "DISPOSED"],
  UNDER_REPAIR: ["IN_STOCK", "ASSIGNED", "LOST", "RETIRED", "DISPOSED"],
  LOST: ["IN_STOCK", "ASSIGNED", "RETIRED", "DISPOSED"], // Recovered assets can go back to IN_STOCK or ASSIGNED
  RETIRED: ["DISPOSED"],
  DISPOSED: [],
};

export function isValidTransition(from: AssetStatus, to: AssetStatus): boolean {
  if (from === to) return true;
  return ALLOWED_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export async function createAsset(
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
        customValues: input.customValues ?? {},
      },
    });

    await writeAuditEntry(
      transaction,
      actorId,
      "CREATE",
      "Asset",
      asset.id,
      input,
      `Registered fixed asset with tag ${input.tag}`
    );

    return asset;
  });
}

export async function updateAsset(
  database: PrismaClient,
  actorId: string,
  id: string,
  input: AssetUpdateInput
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

    // Validate status transition (AST-03)
    if (input.status && input.status !== current.status) {
      if (!isValidTransition(current.status, input.status)) {
        throw new HttpError(
          400,
          "invalid_status_transition",
          `Status transition from ${current.status} to ${input.status} is not allowed`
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
        ...(input.status ? { status: input.status } : {}),
        ...(input.customValues !== undefined ? { customValues: input.customValues } : {}),
      },
    });

    await writeAuditEntry(
      transaction,
      actorId,
      "UPDATE",
      "Asset",
      id,
      input,
      `Updated asset ${updated.tag}`
    );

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

  const where: any = {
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
