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

function failure(status: number, message: string): HttpError {
  return new HttpError(status, "allocation_error", message);
}

/**
 * Creates a new allocation (issuing asset or bulk item quantity)
 */
export async function createAllocation(
  db: PrismaClient,
  actorId: string,
  input: AllocationInput
) {
  if (!input.assetId && !input.itemId) {
    throw new HttpError(400, "allocation_error", "Either assetId or itemId must be specified");
  }
  if (input.assetId && input.itemId) {
    throw new HttpError(400, "allocation_error", "Cannot specify both assetId and itemId in a single allocation");
  }
  if (!input.personId && !input.departmentId) {
    throw new HttpError(400, "allocation_error", "Either personId or departmentId must be specified");
  }

  return await db.$transaction(async (tx) => {
    let beforeState: Record<string, Prisma.InputJsonValue> | undefined;
    let afterState: Record<string, Prisma.InputJsonValue> | undefined;
    let createdAllocation: Prisma.AllocationGetPayload<object> | undefined;

    if (input.assetId) {
      // 1. Asset allocation flow
      const asset = await tx.asset.findUnique({
        where: { id: input.assetId },
        include: { item: { include: { category: true } } },
      });
      if (!asset) {
        throw new HttpError(404, "allocation_error", "Asset not found");
      }
      if (asset.status !== "IN_STOCK") {
        throw new HttpError(400, "allocation_error", `Asset is not IN_STOCK (current status: ${asset.status})`);
      }
      if (asset.item.category.hasStorage) {
        const priorIssue = await tx.allocation.findFirst({ where: { assetId: asset.id, returnedAt: { not: null } } });
        if (priorIssue && (!asset.wipedAt || asset.wipedAt < priorIssue.returnedAt!)) {
          throw failure(400, "Storage device must be wiped after its last return before reissue");
        }
      }

      // Check double-assignment protection
      const activeAllocation = await tx.allocation.findFirst({
        where: {
          assetId: input.assetId,
          returnedAt: null,
        },
      });
      if (activeAllocation) {
        throw new HttpError(400, "allocation_error", "Asset already has an active allocation");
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
        throw new HttpError(404, "allocation_error", "Item not found");
      }

      // Serialize bulk issues for this item so concurrent requests cannot oversubscribe stock.
      await tx.$queryRaw`SELECT id FROM "items" WHERE id = ${input.itemId}::uuid FOR UPDATE`;

      const qtyToAllocate = input.quantity ?? 1;
      if (qtyToAllocate <= 0) {
        throw new HttpError(400, "allocation_error", "Quantity must be greater than 0");
      }

      // Check available stock (Stock movements sum)
      const agg = await tx.stockMovement.aggregate({
        where: { itemId: input.itemId },
        _sum: { quantity: true },
      });
      const stockOnHand = agg._sum.quantity ?? 0;

      // Deduct allocations that are not returned
      const activeAllocations = await tx.allocation.findMany({
        where: {
          itemId: input.itemId,
          returnedAt: null,
        },
        select: { quantity: true, returnedQuantity: true },
      });
      const allocatedQty = activeAllocations.reduce((sum, allocation) => sum + allocation.quantity - allocation.returnedQuantity, 0);
      const availableStock = stockOnHand - allocatedQty;

      if (availableStock < qtyToAllocate) {
        throw new HttpError(400, "allocation_error", `Insufficient stock. Requested: ${qtyToAllocate}, Available: ${availableStock}`);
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

    if (!createdAllocation) throw failure(400, "Allocation could not be created");
    await writeAuditEntry(tx, {
      actorId,
      action: "CREATE_ALLOCATION",
      entity: "Allocation",
      entityId: createdAllocation.id,
      before: beforeState,
      after: JSON.parse(JSON.stringify({ allocation: createdAllocation, ...afterState })) as Prisma.InputJsonValue,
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
  id: string,
  input: AcknowledgementInput,
) {
  return await db.$transaction(async (tx) => {
    const allocation = await tx.allocation.findUnique({
      where: { id },
    });
    if (!allocation) {
      throw new HttpError(404, "allocation_error", "Allocation not found");
    }
    const user = await tx.user.findUnique({ where: { id: actorId }, select: { personId: true } });
    if (allocation.personId !== user?.personId && !input.signature?.trim()) {
      throw new HttpError(403, "holder_acknowledgement_required", "The allocated person must acknowledge receipt, or provide their signed confirmation");
    }
    if (allocation.acknowledgedAt) {
      throw new HttpError(400, "allocation_error", "Allocation is already acknowledged");
    }

    const updated = await tx.allocation.update({
      where: { id },
        data: { acknowledgedAt: new Date() },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "ACKNOWLEDGE_ALLOCATION",
      entity: "Allocation",
      entityId: id,
      before: { acknowledgedAt: null },
      after: { acknowledgedAt: updated.acknowledgedAt, signature: input.signature?.trim() ?? null },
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
      throw new HttpError(404, "allocation_error", "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "allocation_error", "Allocation is already returned");
    }

    const returnedAt = new Date();

    if (allocation.assetId) {
      // Asset return path
      const statusToSet = input.newAssetStatus || "IN_STOCK";
      if (!["IN_STOCK", "UNDER_REPAIR", "RETIRED"].includes(statusToSet)) {
        throw new HttpError(400, "allocation_error", "Invalid return asset status requested");
      }

      const asset = await tx.asset.findUnique({
        where: { id: allocation.assetId },
      });
      if (!asset) {
        throw new HttpError(404, "allocation_error", "Asset associated with allocation not found");
      }

      const beforeAsset = { status: asset.status, condition: asset.condition };

      await tx.asset.update({
        where: { id: allocation.assetId },
        data: {
          status: statusToSet,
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
      const remainingQuantity = allocation.quantity - allocation.returnedQuantity;
      if (qtyToReturn <= 0 || qtyToReturn > remainingQuantity) {
        throw new HttpError(400, "allocation_error", `Returned quantity must be between 1 and remaining quantity (${remainingQuantity})`);
      }

      const returnedQuantity = allocation.returnedQuantity + qtyToReturn;
      const updatedAllocation = await tx.allocation.update({
        where: { id },
        data: {
          returnedAt: returnedQuantity === allocation.quantity ? returnedAt : null,
          returnedQuantity,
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
          returnedAt: returnedQuantity === allocation.quantity ? returnedAt : null,
          returnedQuantity,
          returnCondition: input.condition,
        },
      });

      return updatedAllocation;
    }

    throw new HttpError(500, "allocation_error", "Allocation is missing both assetId and itemId");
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
      throw new HttpError(404, "allocation_error", "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "allocation_error", "Cannot transfer a returned allocation");
    }
    if (!input.toPersonId && !input.toDepartmentId) {
      throw new HttpError(400, "allocation_error", "Either toPersonId or toDepartmentId must be specified for transfer");
    }

    // Verify recipient existence
    if (input.toPersonId) {
      const person = await tx.person.findUnique({ where: { id: input.toPersonId } });
      if (!person) {
        throw new HttpError(404, "allocation_error", "Target person not found");
      }
    }
    if (input.toDepartmentId) {
      const dept = await tx.department.findUnique({ where: { id: input.toDepartmentId } });
      if (!dept) {
        throw new HttpError(404, "allocation_error", "Target department not found");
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
      throw new HttpError(404, "allocation_error", "Allocation not found");
    }
    if (allocation.returnedAt) {
      throw new HttpError(400, "allocation_error", "Cannot record loss on an already returned allocation");
    }

    if (allocation.lossReportedAt) throw failure(400, "A loss report is already awaiting approval");
    const updated = await tx.allocation.update({ where: { id }, data: { lossNote: input.notes, lossReportedAt: new Date() } });
    await writeAuditEntry(tx, { actorId, action: "REPORT_ALLOCATION_LOSS", entity: "Allocation", entityId: id, after: { notes: input.notes, status: "PENDING_APPROVAL" } });
    return updated;
  });
}

export async function approveAllocationLoss(db: PrismaClient, actorId: string, id: string, approval: "DH" | "OPS") {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "allocations" WHERE id = ${id}::uuid FOR UPDATE`;
    const allocation = await tx.allocation.findUnique({ where: { id } });
    if (!allocation?.lossReportedAt || allocation.returnedAt) throw failure(404, "Pending loss report not found");
    if (approval === "DH" && allocation.lossDhApprovedAt) throw failure(400, "Department Head approval already recorded");
    if (approval === "OPS" && allocation.lossOpsApprovedAt) throw failure(400, "IT or Store approval already recorded");
    const otherApprover = approval === "DH" ? allocation.lossOpsApprovedBy : allocation.lossDhApprovedBy;
    if (otherApprover === actorId) throw failure(400, "Loss approvals must be recorded by two different people");
    const now = new Date();
    const updated = await tx.allocation.update({ where: { id }, data: approval === "DH" ? { lossDhApprovedBy: actorId, lossDhApprovedAt: now } : { lossOpsApprovedBy: actorId, lossOpsApprovedAt: now } });
    if (updated.lossDhApprovedAt && updated.lossOpsApprovedAt) {
      if (allocation.assetId) await tx.asset.update({ where: { id: allocation.assetId }, data: { status: "LOST" } });
      await tx.allocation.update({ where: { id }, data: { returnedAt: now, returnCondition: allocation.lossNote } });
    }
    await writeAuditEntry(tx, { actorId, action: "APPROVE_ALLOCATION_LOSS", entity: "Allocation", entityId: id, after: { approval, complete: Boolean(updated.lossDhApprovedAt && updated.lossOpsApprovedAt) } });
    return updated;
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
            email: true,
            person: { select: { name: true } },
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
