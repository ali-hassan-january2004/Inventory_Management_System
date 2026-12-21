import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { writeAuditEntry } from "../../lib/audit.js";
import {
  type StockCountInput,
  type StockMovementListQuery,
  type userListQuerySchema,
} from "@ims/shared";
import type { z } from "zod";
import type { StockMovementType } from "../../generated/prisma/enums.js";

export type StockMovementInput = {
  itemId: string;
  locationId: string;
  type: StockMovementType;
  quantity: number;
  reason?: string;
  referenceType?: string;
  referenceId?: string;
  actorId?: string;
};

export class InsufficientStockError extends Error {
  constructor() {
    super("The movement would make the stock balance negative");
    this.name = "InsufficientStockError";
  }
}

export class InvalidStockMovementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidStockMovementError";
  }
}

type StockDatabase = Pick<PrismaClient, "$transaction">;

export async function recordStockMovement(
  database: StockDatabase,
  input: StockMovementInput,
) {
  if (
    !Number.isSafeInteger(input.quantity) ||
    input.quantity === 0 ||
    Math.abs(input.quantity) > 2_147_483_647
  ) {
    throw new InvalidStockMovementError(
      "Quantity must be a non-zero PostgreSQL integer",
    );
  }

  if (
    (input.type === "ADJUSTMENT" || input.type === "WRITE_OFF") &&
    !input.reason?.trim()
  ) {
    throw new InvalidStockMovementError(
      "Adjustments and write-offs require a reason",
    );
  }

  return database.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      INSERT INTO stock_locks (id, item_id, location_id, created_at, updated_at)
      VALUES (gen_random_uuid(), ${input.itemId}::uuid, ${input.locationId}::uuid, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
      ON CONFLICT (item_id, location_id) DO NOTHING
    `;

    await transaction.$queryRaw`
      SELECT id
      FROM stock_locks
      WHERE item_id = ${input.itemId}::uuid AND location_id = ${input.locationId}::uuid
      FOR UPDATE
    `;

    const current = await transaction.stockMovement.aggregate({
      where: { itemId: input.itemId, locationId: input.locationId },
      _sum: { quantity: true },
    });
    const balance = current._sum.quantity ?? 0;
    const nextBalance = balance + input.quantity;

    if (nextBalance < 0) {
      throw new InsufficientStockError();
    }

    const movement = await transaction.stockMovement.create({
      data: {
        itemId: input.itemId,
        locationId: input.locationId,
        type: input.type,
        quantity: input.quantity,
        reason: input.reason,
        referenceType: input.referenceType,
        referenceId: input.referenceId,
        actorId: input.actorId,
      },
    });

    await transaction.auditLog.create({
      data: {
        action: "stock_movement.created",
        entity: "stock_movement",
        entityId: movement.id,
        actorId: input.actorId,
        after: {
          itemId: input.itemId,
          locationId: input.locationId,
          type: input.type,
          quantity: input.quantity,
          reason: input.reason ?? null,
          balance: nextBalance,
        },
      },
    });

    return { movement, balance: nextBalance };
  });
}

export async function getStockBalance(
  database: Pick<PrismaClient, "stockMovement">,
  itemId: string,
  locationId: string,
): Promise<number> {
  const result = await database.stockMovement.aggregate({
    where: { itemId, locationId },
    _sum: { quantity: true },
  });

  return result._sum.quantity ?? 0;
}

type ListQuery = z.infer<typeof userListQuerySchema>;

function contains(search: string) {
  return { contains: search, mode: "insensitive" as const };
}

export async function listStock(database: PrismaClient, query: ListQuery) {
  const groups = await database.stockMovement.groupBy({
    by: ["itemId", "locationId"],
    _sum: { quantity: true },
  });
  let rows = groups.map((group) => ({
    itemId: group.itemId,
    locationId: group.locationId,
    balance: group._sum.quantity ?? 0,
  }));
  if (query.search) {
    const term = query.search;
    const itemIds = new Set(
      (
        await database.item.findMany({
          where: { name: contains(term) },
          select: { id: true },
        })
      ).map((item) => item.id),
    );
    const locationIds = new Set(
      (
        await database.location.findMany({
          where: { name: contains(term) },
          select: { id: true },
        })
      ).map((location) => location.id),
    );
    rows = rows.filter(
      (row) => itemIds.has(row.itemId) || locationIds.has(row.locationId),
    );
  }
  const itemIds = [...new Set(rows.map((row) => row.itemId))];
  const locationIds = [...new Set(rows.map((row) => row.locationId))];
  const items = await database.item.findMany({
    where: { id: { in: itemIds } },
    select: { id: true, name: true, unit: true, reorderLevel: true },
  });
  const locations = await database.location.findMany({
    where: { id: { in: locationIds } },
    select: { id: true, name: true, type: true },
  });
  const itemById = new Map(items.map((item) => [item.id, item]));
  const locationById = new Map(
    locations.map((location) => [location.id, location]),
  );
  const result = rows.map((row) => {
    const item = itemById.get(row.itemId);
    const location = locationById.get(row.locationId);
    if (!item || !location) {
      throw new HttpError(
        500,
        "stock_reference_missing",
        "A stock movement references a missing item or location",
      );
    }
    return {
      itemId: row.itemId,
      locationId: row.locationId,
      item,
      location,
      balance: row.balance,
      lowStock: row.balance <= item.reorderLevel,
    };
  });
  const skip = (query.page - 1) * query.limit;
  return {
    items: result.slice(skip, skip + query.limit),
    page: query.page,
    limit: query.limit,
    total: result.length,
  };
}

export async function listStockMovements(
  database: PrismaClient,
  query: StockMovementListQuery,
) {
  const where: Prisma.StockMovementWhereInput = {
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.locationId ? { locationId: query.locationId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.search
      ? {
          OR: [
            { item: { name: contains(query.search) } },
            { location: { name: contains(query.search) } },
            { reason: contains(query.search) },
          ],
        }
      : {}),
  };
  const [movements, total] = await Promise.all([
    database.stockMovement.findMany({
      where,
      include: {
        item: { select: { id: true, name: true } },
        location: { select: { id: true, name: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.stockMovement.count({ where }),
  ]);
  return {
    items: movements.map((movement) => ({
      id: movement.id,
      itemId: movement.itemId,
      locationId: movement.locationId,
      type: movement.type,
      quantity: movement.quantity,
      reason: movement.reason,
      referenceType: movement.referenceType,
      referenceId: movement.referenceId,
      actorId: movement.actorId,
      createdAt: movement.createdAt,
      item: movement.item,
      location: movement.location,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function requireStockRefs(
  database: PrismaClient,
  input: StockMovementInput,
) {
  const item = await database.item.findUnique({ where: { id: input.itemId } });
  if (!item) throw new HttpError(404, "item_not_found", "Item not found");
  const location = await database.location.findUnique({
    where: { id: input.locationId },
  });
  if (!location) throw new HttpError(404, "location_not_found", "Location not found");
}

export async function createStockCount(
  database: PrismaClient,
  actorId: string,
  input: StockCountInput,
) {
  const item = await database.item.findUnique({ where: { id: input.itemId } });
  if (!item) throw new HttpError(404, "item_not_found", "Item not found");
  const location = await database.location.findUnique({
    where: { id: input.locationId },
  });
  if (!location) throw new HttpError(404, "location_not_found", "Location not found");
  return database.$transaction(async (transaction) => {
    const existing = await transaction.stockCount.findFirst({
      where: {
        itemId: input.itemId,
        locationId: input.locationId,
        status: "OPEN",
      },
    });
    if (existing) {
      throw new HttpError(
        409,
        "stock_count_already_open",
        "An open physical count already exists for this item and location",
      );
    }
    const expected = await transaction.stockMovement.aggregate({
      where: { itemId: input.itemId, locationId: input.locationId },
      _sum: { quantity: true },
    });
    const count = await transaction.stockCount.create({
      data: {
        itemId: input.itemId,
        locationId: input.locationId,
        expectedQuantity: expected._sum.quantity ?? 0,
        countedQuantity: input.countedQuantity,
        status: "OPEN",
        createdBy: actorId,
      },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "stock_count.created",
      entity: "stock_count",
      entityId: count.id,
      after: {
        itemId: count.itemId,
        locationId: count.locationId,
        expectedQuantity: count.expectedQuantity,
        countedQuantity: count.countedQuantity,
        status: count.status,
      },
    });
    return count;
  });
}

export async function approveStockCount(
  database: PrismaClient,
  actorId: string,
  countId: string,
) {
  return database.$transaction(async (transaction) => {
    const count = await transaction.stockCount.findUnique({
      where: { id: countId },
    });
    if (!count) {
      throw new HttpError(404, "stock_count_not_found", "Stock count not found");
    }
    if (count.status !== "OPEN") {
      throw new HttpError(
        409,
        "stock_count_already_approved",
        "Only open stock counts can be approved",
      );
    }
    if (count.createdBy && count.createdBy === actorId) {
      throw new HttpError(
        403,
        "stock_count_approver_forbidden",
        "The approver must differ from the person who created the count",
      );
    }
    const delta = count.countedQuantity - count.expectedQuantity;
    if (delta !== 0) {
      const movement = await transaction.stockMovement.create({
        data: {
          itemId: count.itemId,
          locationId: count.locationId,
          type: "ADJUSTMENT",
          quantity: delta,
          reason: "Physical count adjustment",
          actorId,
        },
      });
      await writeAuditEntry(transaction, {
        actorId,
        action: "stock_movement.created",
        entity: "stock_movement",
        entityId: movement.id,
        after: {
          itemId: movement.itemId,
          locationId: movement.locationId,
          type: movement.type,
          quantity: movement.quantity,
          reason: movement.reason,
          actorId: movement.actorId,
        },
      });
    }
    const updated = await transaction.stockCount.update({
      where: { id: count.id },
      data: { status: "APPROVED" },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "stock_count.approved",
      entity: "stock_count",
      entityId: updated.id,
      after: {
        itemId: updated.itemId,
        locationId: updated.locationId,
        expectedQuantity: updated.expectedQuantity,
        countedQuantity: updated.countedQuantity,
        status: updated.status,
      },
    });
    return updated;
  });
}

export async function listStockCounts(database: PrismaClient) {
  return database.stockCount.findMany({
    include: {
      item: { select: { id: true, name: true } },
      location: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "asc" },
  });
}
