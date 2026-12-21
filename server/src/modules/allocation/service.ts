import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { writeAuditEntry } from "../../lib/audit.js";
import type {
  AllocationInput,
  AcknowledgementInput,
  ReturnInput,
  TransferInput,
  LossInput,
} from "@ims/shared";

/**
 * Creates a new allocation (issuing asset or bulk item quantity)
 */
export async function createAllocation(
  db: PrismaClient,
  actorId: string,
  input: AllocationInput
) {
  if (!input.assetId && !input.itemId) {
    throw new HttpError(400, "Either assetId or itemId must be specified");
  }
  if (input.assetId && input.itemId) {
    throw new HttpError(400, "Cannot specify both assetId and itemId in a single allocation");
  }
  if (!input.personId && !input.departmentId) {
    throw new HttpError(400, "Either personId or departmentId must be specified");
  }

  return await db.$transaction(async (tx) => {
    let beforeState: any = null;
    let afterState: any = null;
    let createdAllocation: any = null;

    if (input.assetId) {
      // 1. Asset allocation flow
      const asset = await tx.asset.findUnique({
        where: { id: input.assetId },
      });
      if (!asset) {
        throw new HttpError(404, "Asset not found");
      }
      if (asset.status !== "IN_STOCK") {
        throw new HttpError(400, `Asset is not IN_STOCK (current status: ${asset.status})`);
      }

      // Check double-assignment protection
      const activeAllocation = await tx.allocation.findFirst({
        where: {
          assetId: input.assetId,
          returnedAt: null,
        },
      });
      if (activeAllocation) {
        throw new HttpError(400, "Asset already has an active allocation");
      }

      beforeState = { assetStatus: asset.status };

      // Update Asset Status to ASSIGNED
      await tx.asset.update({
        where: { id: input.assetId },
        data: { status: "ASSIGNED" },
      });

      afterState = { assetStatus: "ASSIGNED" };

      // Create allocation record
      createdAllocation = await tx.allocation.create({
        data: {
          assetId: input.assetId,
          quantity: 1,
          personId: input.personId || null,
          departmentId: input.departmentId || null,
          locationId: input.locationId || null,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          issuedById: actorId,
        },
      });
    } else if (input.itemId) {
      // 2. Bulk Item quantity allocation flow
      const item = await tx.item.findUnique({
        where: { id: input.itemId },
      });
      if (!item) {
        throw new HttpError(404, "Item not found");
      }

      const qtyToAllocate = input.quantity ?? 1;
      if (qtyToAllocate <= 0) {
        throw new HttpError(400, "Quantity must be greater than 0");
      }

      // Check available stock (Stock movements sum)
      const agg = await tx.stockMovement.aggregate({
        where: { itemId: input.itemId },
        _sum: { quantity: true },
      });
      const stockOnHand = agg._sum.quantity ?? 0;

      // Deduct allocations that are not returned
      const activeAllocationsSum = await tx.allocation.aggregate({
        where: {
          itemId: input.itemId,
          returnedAt: null,
        },
        _sum: { quantity: true },
      });
      const allocatedQty = activeAllocationsSum._sum.quantity ?? 0;
      const availableStock = stockOnHand - allocatedQty;

      if (availableStock < qtyToAllocate) {
        throw new HttpError(400, `Insufficient stock. Requested: ${qtyToAllocate}, Available: ${availableStock}`);
      }

      createdAllocation = await tx.allocation.create({
        data: {
          itemId: input.itemId,
          quantity: qtyToAllocate,
          personId: input.personId || null,
          departmentId: input.departmentId || null,
          locationId: input.locationId || null,
          dueAt: input.dueAt ? new Date(input.dueAt) : null,
          issuedById: actorId,
        },
      });
    }

    await writeAuditEntry(tx, {
      actorId,
      action: "CREATE_ALLOCATION",
      entity: "Allocation",
      entityId: createdAllocation.id,
      before: beforeState,
      after: {
        allocation: createdAllocation,
        ...afterState,
      },
    });

    return createdAllocation;
  });
}

/**
 * Acknowledges an allocation
 */
export async function acknowledgeAllocation(
  db: PrismaClient,
  actorId: string,
  id: string
) {
  return await db.$transaction(async (tx) => {
    const allocation = await tx.allocation.findUnique({
      where: { id },
    });
    if (!allocation) {
      throw new HttpError(404, "Allocation not found");
    }
    if (allocation.acknowledgedAt) {
      throw new HttpError(400, "Allocation is already acknowledged");
    }

    const updated = await tx.allocation.update({
      where: { id },
      data: {
        acknowledgedAt: new Date(),
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "ACKNOWLEDGE_ALLOCATION",
      entity: "Allocation",
      entityId: id,
      before: { acknowledgedAt: null },
      after: { acknowledgedAt: updated.acknowledgedAt },
    });

    return updated;
  });
}

/**
 * Returns an active allocation
 */
export async function returnAllocation(
  db: PrismaClient,
  actorId: string,
  id: string,
  input: ReturnInput
) {
  return await db.$transaction(async (tx) => {
    const allocation = await tx.allocation.findUnique({
      where: { id },
    });
    if (!allocation) {
      throw new HttpError(404, "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "Allocation is already returned");
    }

    const returnedAt = new Date();

    if (allocation.assetId) {
      // Asset return path
      const statusToSet = input.newAssetStatus || "IN_STOCK";
      if (!["IN_STOCK", "UNDER_REPAIR", "RETIRED"].includes(statusToSet)) {
        throw new HttpError(400, "Invalid return asset status requested");
      }

      const asset = await tx.asset.findUnique({
        where: { id: allocation.assetId },
      });
      if (!asset) {
        throw new HttpError(404, "Asset associated with allocation not found");
      }

      const beforeAsset = { status: asset.status, condition: asset.condition };

      await tx.asset.update({
        where: { id: allocation.assetId },
        data: {
          status: statusToSet as any,
          condition: input.condition || asset.condition,
        },
      });

      const updatedAllocation = await tx.allocation.update({
        where: { id },
        data: {
          returnedAt,
          returnedQuantity: 1,
          returnCondition: input.condition,
        },
      });

      await writeAuditEntry(tx, {
        actorId,
        action: "RETURN_ALLOCATION",
        entity: "Allocation",
        entityId: id,
        before: {
          returnedAt: null,
          returnedQuantity: 0,
          returnCondition: null,
          asset: beforeAsset,
        },
        after: {
          returnedAt,
          returnedQuantity: 1,
          returnCondition: input.condition,
          asset: { status: statusToSet, condition: input.condition },
        },
      });

      return updatedAllocation;
    } else if (allocation.itemId) {
      // Bulk Item return path
      const qtyToReturn = input.returnedQuantity;
      if (qtyToReturn <= 0 || qtyToReturn > allocation.quantity) {
        throw new HttpError(400, `Returned quantity must be between 1 and allocated quantity (${allocation.quantity})`);
      }

      const updatedAllocation = await tx.allocation.update({
        where: { id },
        data: {
          returnedAt,
          returnedQuantity: qtyToReturn,
          returnCondition: input.condition,
        },
      });

      await writeAuditEntry(tx, {
        actorId,
        action: "RETURN_ALLOCATION",
        entity: "Allocation",
        entityId: id,
        before: {
          returnedAt: null,
          returnedQuantity: allocation.returnedQuantity,
          returnCondition: null,
        },
        after: {
          returnedAt,
          returnedQuantity: qtyToReturn,
          returnCondition: input.condition,
        },
      });

      return updatedAllocation;
    }

    throw new HttpError(500, "Allocation is missing both assetId and itemId");
  });
}

/**
 * Transfers active allocation to a new person or department
 */
export async function transferAllocation(
  db: PrismaClient,
  actorId: string,
  id: string,
  input: TransferInput
) {
  return await db.$transaction(async (tx) => {
    const allocation = await tx.allocation.findUnique({
      where: { id },
    });
    if (!allocation) {
      throw new HttpError(404, "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "Cannot transfer a returned allocation");
    }
    if (!input.toPersonId && !input.toDepartmentId) {
      throw new HttpError(400, "Either toPersonId or toDepartmentId must be specified for transfer");
    }

    // Verify recipient existence
    if (input.toPersonId) {
      const person = await tx.person.findUnique({ where: { id: input.toPersonId } });
      if (!person) {
        throw new HttpError(404, "Target person not found");
      }
    }
    if (input.toDepartmentId) {
      const dept = await tx.department.findUnique({ where: { id: input.toDepartmentId } });
      if (!dept) {
        throw new HttpError(404, "Target department not found");
      }
    }

    const beforeState = {
      personId: allocation.personId,
      departmentId: allocation.departmentId,
    };

    const updated = await tx.allocation.update({
      where: { id },
      data: {
        personId: input.toPersonId || null,
        departmentId: input.toDepartmentId || null,
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "TRANSFER_ALLOCATION",
      entity: "Allocation",
      entityId: id,
      before: beforeState,
      after: {
        personId: updated.personId,
        departmentId: updated.departmentId,
      },
    });

    return updated;
  });
}

/**
 * Records allocation loss
 */
export async function recordAllocationLoss(
  db: PrismaClient,
  actorId: string,
  id: string,
  input: LossInput
) {
  return await db.$transaction(async (tx) => {
    const allocation = await tx.allocation.findUnique({
      where: { id },
    });
    if (!allocation) {
      throw new HttpError(404, "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "Cannot record loss on an already returned allocation");
    }

    const returnedAt = new Date();

    if (allocation.assetId) {
      // 1. For asset: update status to LOST
      const asset = await tx.asset.findUnique({
        where: { id: allocation.assetId },
      });
      if (!asset) {
        throw new HttpError(404, "Asset associated with allocation not found");
      }

      const beforeAsset = { status: asset.status };

      await tx.asset.update({
        where: { id: allocation.assetId },
        data: {
          status: "LOST",
        },
      });

      const updatedAllocation = await tx.allocation.update({
        where: { id },
        data: {
          returnedAt,
          returnCondition: input.notes,
        },
      });

      await writeAuditEntry(tx, {
        actorId,
        action: "RECORD_LOSS",
        entity: "Allocation",
        entityId: id,
        before: {
          returnedAt: null,
          returnCondition: null,
          asset: beforeAsset,
        },
        after: {
          returnedAt,
          returnCondition: input.notes,
          asset: { status: "LOST" },
        },
      });

      return updatedAllocation;
    } else if (allocation.itemId) {
      // 2. For items: retire active allocation with loss notes
      const updatedAllocation = await tx.allocation.update({
        where: { id },
        data: {
          returnedAt,
          returnCondition: input.notes,
        },
      });

      await writeAuditEntry(tx, {
        actorId,
        action: "RECORD_LOSS",
        entity: "Allocation",
        entityId: id,
        before: {
          returnedAt: null,
          returnCondition: null,
        },
        after: {
          returnedAt,
          returnCondition: input.notes,
        },
      });

      return updatedAllocation;
    }

    throw new HttpError(500, "Allocation is missing both assetId and itemId");
  });
}

/**
 * List allocation records
 */
export async function listAllocations(
  db: PrismaClient,
  query: {
    personId?: string;
    departmentId?: string;
    itemId?: string;
    assetId?: string;
    status?: "active" | "returned" | "all";
    limit?: number;
    offset?: number;
  }
) {
  const where: Prisma.AllocationWhereInput = {};

  if (query.personId) {
    where.personId = query.personId;
  }
  if (query.departmentId) {
    where.departmentId = query.departmentId;
  }
  if (query.itemId) {
    where.itemId = query.itemId;
  }
  if (query.assetId) {
    where.assetId = query.assetId;
  }

  if (query.status === "active") {
    where.returnedAt = null;
  } else if (query.status === "returned") {
    where.returnedAt = { not: null };
  }

  const limit = query.limit ? Number(query.limit) : 50;
  const offset = query.offset ? Number(query.offset) : 0;

  const [items, total] = await Promise.all([
    db.allocation.findMany({
      where,
      include: {
        asset: true,
        item: true,
        person: true,
        department: true,
        location: true,
        issuer: {
          select: {
            id: true,
            username: true,
            fullName: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      skip: offset,
    }),
    db.allocation.count({ where }),
  ]);

  return { items, total, limit, offset };
}
