import type { PrismaClient } from "../../generated/prisma/client.js";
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
