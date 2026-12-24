import type {
  CreateRequestInput,
  RequestFulfilInput,
  RequestListQuery,
} from "@ims/shared";
import type {
  Prisma,
  PrismaClient,
  RequestStatus,
} from "../../generated/prisma/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";
import { notifyRoleCodes, notifyUsers } from "../notifications/service.js";

export type RequestActor = {
  userId: string;
  roles: string[];
};

const ALLOWED_REQUEST_TRANSITIONS: Record<RequestStatus, RequestStatus[]> = {
  SUBMITTED: ["APPROVED", "REJECTED", "CANCELLED"],
  APPROVED: ["FULFILLED", "AWAITING_PURCHASE", "CANCELLED"],
  AWAITING_PURCHASE: ["APPROVED", "CANCELLED"],
  REJECTED: [],
  CANCELLED: [],
  FULFILLED: [],
};

export function canTransitionRequestStatus(
  from: RequestStatus,
  to: RequestStatus,
): boolean {
  return ALLOWED_REQUEST_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * SRS REQ-02, REQ-05, AC-06:
 * Regular employees route to DH; a DH's own request routes to MG.
 */
export function determineInitialApproverRole(
  requesterRoles: string[],
  isDepartmentHead: boolean,
  hasDepartmentHead: boolean,
): "DH" | "MG" {
  if (isDepartmentHead || requesterRoles.includes("DH") || !hasDepartmentHead) {
    return "MG";
  }
  return "DH";
}

type TxClient = Prisma.TransactionClient;

export async function nextRequestNumber(
  tx: TxClient,
  prefix: "REQ" | "PRQ",
): Promise<string> {
  const count = await tx.request.count();
  let seq = count + 1;
  while (true) {
    const candidate = `${prefix}-${String(seq).padStart(5, "0")}`;
    const existing = await tx.request.findUnique({
      where: { number: candidate },
      select: { id: true },
    });
    if (!existing) return candidate;
    seq += 1;
  }
}

export async function getAvailableStockForItems(
  db: PrismaClient | TxClient,
  itemIds: string[],
): Promise<Map<string, number>> {
  const uniqueIds = [...new Set(itemIds)];
  const availability = new Map<string, number>();
  if (uniqueIds.length === 0) return availability;

  const items = await db.item.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      category: { select: { trackingType: true } },
    },
  });

  const assetItemIds = items
    .filter((i) => i.category.trackingType === "ASSET")
    .map((i) => i.id);
  const qtyItemIds = items
    .filter((i) => i.category.trackingType === "QUANTITY")
    .map((i) => i.id);

  if (assetItemIds.length > 0) {
    const assetCounts = await db.asset.groupBy({
      by: ["itemId"],
      where: {
        itemId: { in: assetItemIds },
        status: "IN_STOCK",
        allocations: { none: { returnedAt: null } },
      },
      _count: true,
    });
    for (const id of assetItemIds) availability.set(id, 0);
    for (const row of assetCounts) availability.set(row.itemId, row._count);
  }

  if (qtyItemIds.length > 0) {
    const [movements, activeAllocs] = await Promise.all([
      db.stockMovement.groupBy({
        by: ["itemId"],
        where: { itemId: { in: qtyItemIds } },
        _sum: { quantity: true },
      }),
      db.allocation.findMany({
        where: {
          itemId: { in: qtyItemIds },
          returnedAt: null,
        },
        select: { itemId: true, quantity: true, returnedQuantity: true },
      }),
    ]);

    const onHand = new Map<string, number>();
    for (const m of movements) {
      onHand.set(m.itemId, m._sum.quantity ?? 0);
    }
    const allocated = new Map<string, number>();
    for (const alloc of activeAllocs) {
      if (!alloc.itemId) continue;
      const net = Math.max(0, alloc.quantity - alloc.returnedQuantity);
      allocated.set(alloc.itemId, (allocated.get(alloc.itemId) ?? 0) + net);
    }
    for (const id of qtyItemIds) {
      availability.set(
        id,
        Math.max(0, (onHand.get(id) ?? 0) - (allocated.get(id) ?? 0)),
      );
    }
  }

  return availability;
}

async function resolveActorPerson(db: PrismaClient | TxClient, userId: string) {
  const user = await db.user.findUnique({
    where: { id: userId },
    include: {
      person: {
        include: {
          department: { select: { id: true, name: true, headPersonId: true } },
          headedDepartments: { select: { id: true, name: true } },
        },
      },
    },
  });
  if (!user) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  return user;
}

export async function createRequest(
  database: PrismaClient,
  actor: RequestActor,
  input: CreateRequestInput,
) {
  return database.$transaction(async (tx) => {
    const user = await resolveActorPerson(tx, actor.userId);
    const itemIds = [...new Set(input.lines.map((line) => line.itemId))];
    const items = await tx.item.findMany({
      where: { id: { in: itemIds }, isActive: true },
      select: { id: true, name: true },
    });
    if (items.length !== itemIds.length) {
      throw new HttpError(
        400,
        "invalid_item",
        "One or more selected items were not found or are inactive",
      );
    }

    const isDeptHead =
      user.person.headedDepartments.length > 0 ||
      user.person.department?.headPersonId === user.person.id;
    const hasDepartmentHead = Boolean(user.person.department?.headPersonId);
    const approverRole = determineInitialApproverRole(
      actor.roles,
      isDeptHead,
      hasDepartmentHead,
    );

    const number = await nextRequestNumber(
      tx,
      input.type === "PURCHASE" ? "PRQ" : "REQ",
    );

    const created = await tx.request.create({
      data: {
        number,
        type: input.type,
        status: "SUBMITTED",
        requesterId: user.person.id,
        departmentId: user.person.departmentId,
        reason: input.reason,
        assignedApproverRole: approverRole,
        lines: {
          create: input.lines.map((line) => ({
            itemId: line.itemId,
            quantity: line.quantity,
            estimatedCost: line.estimatedCost ?? null,
          })),
        },
        approvals: {
          create: {
            step: 1,
            role: approverRole,
            decision: "PENDING",
          },
        },
      },
      include: {
        requester: { select: { id: true, name: true, employeeCode: true } },
        department: { select: { id: true, name: true } },
        lines: {
          include: {
            item: {
              select: {
                id: true,
                name: true,
                unit: true,
                category: {
                  select: {
                    name: true,
                    trackingType: true,
                    ownerRole: { select: { code: true } },
                  },
                },
              },
            },
          },
        },
        approvals: { orderBy: { step: "asc" } },
      },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.created",
      entity: "Request",
      entityId: created.id,
      after: {
        number: created.number,
        type: created.type,
        status: created.status,
        assignedApproverRole: approverRole,
        reason: created.reason,
        lineCount: created.lines.length,
      },
    });

    await notifyRoleCodes(tx, [approverRole], {
      type: "APPROVAL_NEEDED",
      title: `Approval needed: ${created.number}`,
      message: `${user.person.name} submitted ${created.number} (${created.reason.slice(0, 120)})`,
      entity: "Request",
      entityId: created.id,
      departmentId: approverRole === "DH" ? user.person.departmentId : null,
      excludeUserId: actor.userId,
    });

    const availability = await getAvailableStockForItems(tx, itemIds);
    return {
      ...created,
      lines: created.lines.map((line) => ({
        ...line,
        availableStock: availability.get(line.itemId) ?? 0,
      })),
    };
  });
}

function includeRequestDetails() {
  return {
    requester: {
      select: {
        id: true,
        name: true,
        employeeCode: true,
        user: { select: { id: true } },
      },
    },
    department: { select: { id: true, name: true } },
    assignedApprover: {
      select: { id: true, person: { select: { name: true } } },
    },
    lines: {
      include: {
        item: {
          select: {
            id: true,
            name: true,
            unit: true,
            category: {
              select: {
                id: true,
                name: true,
                trackingType: true,
                ownerRole: { select: { code: true } },
              },
            },
          },
        },
      },
    },
    approvals: {
      orderBy: { step: "asc" as const },
      include: {
        approver: {
          select: { id: true, person: { select: { name: true } } },
        },
      },
    },
  };
}

export async function listRequests(
  database: PrismaClient,
  actor: RequestActor,
  query: RequestListQuery,
) {
  const user = await resolveActorPerson(database, actor.userId);
  const deptIds = new Set<string>();
  if (user.person.departmentId) deptIds.add(user.person.departmentId);
  for (const dept of user.person.headedDepartments) deptIds.add(dept.id);

  const andClauses: Prisma.RequestWhereInput[] = [];
  if (query.status) andClauses.push({ status: query.status });
  if (query.type) andClauses.push({ type: query.type });
  if (query.search) {
    andClauses.push({
      OR: [
        { number: { contains: query.search, mode: "insensitive" } },
        { reason: { contains: query.search, mode: "insensitive" } },
        {
          requester: { name: { contains: query.search, mode: "insensitive" } },
        },
        {
          lines: {
            some: {
              item: { name: { contains: query.search, mode: "insensitive" } },
            },
          },
        },
      ],
    });
  }

  if (query.view === "mine") {
    andClauses.push({ requesterId: user.person.id });
  } else if (query.view === "approvals") {
    const canApproveAll = actor.roles.some((r) =>
      ["SA", "MG", "FN"].includes(r),
    );
    const isDh =
      actor.roles.includes("DH") || user.person.headedDepartments.length > 0;
    if (!canApproveAll && !isDh) {
      throw new HttpError(403, "forbidden", "You do not have approval access");
    }
    andClauses.push({
      status: "SUBMITTED",
      requesterId: { not: user.person.id },
      OR: [
        { assignedApproverId: actor.userId },
        ...(actor.roles.includes("SA") ? [{ id: { not: undefined } }] : []),
        ...(actor.roles.includes("MG") ? [{ assignedApproverRole: "MG" }] : []),
        ...(actor.roles.includes("FN") ? [{ assignedApproverRole: "FN" }] : []),
        ...(isDh && deptIds.size > 0
          ? [
              {
                assignedApproverRole: "DH",
                departmentId: { in: [...deptIds] },
              },
            ]
          : []),
      ],
    });
  } else if (query.view === "fulfilment") {
    const canFulfil = actor.roles.some((r) => ["SA", "IT", "ST"].includes(r));
    if (!canFulfil) {
      throw new HttpError(
        403,
        "forbidden",
        "You do not have fulfilment access",
      );
    }
    andClauses.push({
      status: { in: ["APPROVED", "AWAITING_PURCHASE"] },
    });
  } else {
    const canViewAll = actor.roles.some((r) =>
      ["SA", "IT", "ST", "HR", "PR", "FN", "MG", "AU"].includes(r),
    );
    if (!canViewAll) {
      andClauses.push({
        OR: [
          { requesterId: user.person.id },
          ...(deptIds.size > 0 ? [{ departmentId: { in: [...deptIds] } }] : []),
        ],
      });
    }
  }

  const where: Prisma.RequestWhereInput =
    andClauses.length > 0 ? { AND: andClauses } : {};

  const [requests, total] = await Promise.all([
    database.request.findMany({
      where,
      include: includeRequestDetails(),
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.request.count({ where }),
  ]);

  const allItemIds = requests.flatMap((r) => r.lines.map((l) => l.itemId));
  const availability = await getAvailableStockForItems(database, allItemIds);

  return {
    items: requests.map((req) => ({
      ...req,
      lines: req.lines.map((line) => ({
        ...line,
        availableStock: availability.get(line.itemId) ?? 0,
      })),
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getRequestById(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
) {
  const user = await resolveActorPerson(database, actor.userId);
  const request = await database.request.findUnique({
    where: { id },
    include: includeRequestDetails(),
  });
  if (!request) {
    throw new HttpError(404, "request_not_found", "Request not found");
  }

  const canViewAll = actor.roles.some((r) =>
    ["SA", "IT", "ST", "HR", "PR", "FN", "MG", "AU"].includes(r),
  );
  const isOwnDept =
    actor.roles.includes("DH") &&
    request.departmentId &&
    (request.departmentId === user.person.departmentId ||
      user.person.headedDepartments.some((d) => d.id === request.departmentId));
  const isRequester = request.requesterId === user.person.id;

  if (!canViewAll && !isOwnDept && !isRequester) {
    throw new HttpError(403, "forbidden", "You do not have permission");
  }

  const availability = await getAvailableStockForItems(
    database,
    request.lines.map((l) => l.itemId),
  );
  return {
    ...request,
    lines: request.lines.map((line) => ({
      ...line,
      availableStock: availability.get(line.itemId) ?? 0,
    })),
  };
}

async function assertCanDecide(
  tx: TxClient,
  actor: RequestActor,
  request: {
    id: string;
    status: RequestStatus;
    requesterId: string;
    departmentId: string | null;
    assignedApproverRole: string | null;
    assignedApproverId: string | null;
  },
) {
  const user = await resolveActorPerson(tx, actor.userId);
  if (request.status !== "SUBMITTED") {
    throw new HttpError(
      409,
      "invalid_request_status",
      `Cannot decide a request in ${request.status} status`,
    );
  }
  // BR-04 / REQ-05: nobody may approve or reject their own request
  if (request.requesterId === user.person.id) {
    throw new HttpError(
      403,
      "self_approval_forbidden",
      "You cannot approve or reject your own request",
    );
  }

  if (actor.roles.includes("SA")) return user;
  if (request.assignedApproverId === actor.userId) return user;

  const role = request.assignedApproverRole;
  if (role === "DH") {
    const isDh =
      actor.roles.includes("DH") || user.person.headedDepartments.length > 0;
    const coversDept =
      !request.departmentId ||
      user.person.departmentId === request.departmentId ||
      user.person.headedDepartments.some((d) => d.id === request.departmentId);
    if (isDh && coversDept) return user;
  } else if (role && actor.roles.includes(role)) {
    return user;
  }

  throw new HttpError(
    403,
    "forbidden",
    `Only ${role ?? "the assigned approver"} can decide this request`,
  );
}

export async function approveRequest(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  comment?: string,
) {
  return database.$transaction(async (tx) => {
    const current = await tx.request.findUnique({
      where: { id },
      include: {
        requester: { select: { user: { select: { id: true } } } },
        lines: {
          include: {
            item: {
              select: {
                category: { select: { ownerRole: { select: { code: true } } } },
              },
            },
          },
        },
      },
    });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }

    await assertCanDecide(tx, actor, current);

    const updated = await tx.request.update({
      where: { id },
      data: { status: "APPROVED" },
    });

    await tx.approval.updateMany({
      where: { requestId: id, decision: "PENDING" },
      data: {
        approverId: actor.userId,
        decision: "APPROVED",
        comment: comment ?? null,
        decidedAt: new Date(),
      },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.approved",
      entity: "Request",
      entityId: id,
      before: { status: current.status },
      after: { status: "APPROVED", comment: comment ?? null },
    });

    if (current.requester.user?.id) {
      await notifyUsers(tx, {
        userIds: [current.requester.user.id],
        type: "REQUEST_UPDATE",
        title: `Request approved: ${current.number}`,
        message: `Your request ${current.number} was approved and sent for fulfilment.`,
        entity: "Request",
        entityId: id,
      });
    }

    const ownerRoles = [
      ...new Set(current.lines.map((l) => l.item.category.ownerRole.code)),
    ];
    await notifyRoleCodes(
      tx,
      ownerRoles.length > 0 ? ownerRoles : ["IT", "ST"],
      {
        type: "REQUEST_UPDATE",
        title: `Ready to fulfil: ${current.number}`,
        message: `Approved request ${current.number} is awaiting fulfilment.`,
        entity: "Request",
        entityId: id,
        excludeUserId: actor.userId,
      },
    );

    return updated;
  });
}

export async function rejectRequest(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  comment: string,
) {
  if (!comment.trim()) {
    throw new HttpError(
      400,
      "reason_required",
      "A reason is required to reject a request",
    );
  }

  return database.$transaction(async (tx) => {
    const current = await tx.request.findUnique({
      where: { id },
      include: { requester: { select: { user: { select: { id: true } } } } },
    });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }

    await assertCanDecide(tx, actor, current);

    const updated = await tx.request.update({
      where: { id },
      data: { status: "REJECTED" },
    });

    await tx.approval.updateMany({
      where: { requestId: id, decision: "PENDING" },
      data: {
        approverId: actor.userId,
        decision: "REJECTED",
        comment: comment.trim(),
        decidedAt: new Date(),
      },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.rejected",
      entity: "Request",
      entityId: id,
      before: { status: current.status },
      after: { status: "REJECTED", comment: comment.trim() },
    });

    if (current.requester.user?.id) {
      await notifyUsers(tx, {
        userIds: [current.requester.user.id],
        type: "REQUEST_UPDATE",
        title: `Request rejected: ${current.number}`,
        message: `${current.number} was rejected: ${comment.trim()}`,
        entity: "Request",
        entityId: id,
      });
    }

    return updated;
  });
}

export async function cancelRequest(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  comment?: string,
) {
  return database.$transaction(async (tx) => {
    const user = await resolveActorPerson(tx, actor.userId);
    const current = await tx.request.findUnique({ where: { id } });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }
    if (!canTransitionRequestStatus(current.status, "CANCELLED")) {
      throw new HttpError(
        409,
        "invalid_request_status",
        `Cannot cancel a request in ${current.status} status`,
      );
    }
    const isRequester = current.requesterId === user.person.id;
    if (!isRequester && !actor.roles.includes("SA")) {
      throw new HttpError(
        403,
        "forbidden",
        "Only the requester or Super Admin can cancel this request",
      );
    }

    const updated = await tx.request.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.cancelled",
      entity: "Request",
      entityId: id,
      before: { status: current.status },
      after: { status: "CANCELLED", comment: comment ?? null },
    });

    return updated;
  });
}

export async function reassignRequestApprover(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  input: {
    approverUserId?: string;
    approverRole?: "DH" | "FN" | "MG";
    comment: string;
  },
) {
  if (!actor.roles.includes("SA")) {
    throw new HttpError(
      403,
      "forbidden",
      "Only Super Admin may reassign an approver",
    );
  }
  if (!input.approverUserId && !input.approverRole) {
    throw new HttpError(
      400,
      "missing_target",
      "Provide an approver user or role",
    );
  }

  return database.$transaction(async (tx) => {
    const current = await tx.request.findUnique({ where: { id } });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }
    if (current.status !== "SUBMITTED") {
      throw new HttpError(
        409,
        "invalid_request_status",
        "Only submitted requests can be reassigned",
      );
    }

    const nextRole = input.approverRole ?? current.assignedApproverRole;
    const updated = await tx.request.update({
      where: { id },
      data: {
        assignedApproverRole: nextRole,
        assignedApproverId: input.approverUserId ?? null,
      },
    });

    const stepCount = await tx.approval.count({ where: { requestId: id } });
    await tx.approval.create({
      data: {
        requestId: id,
        step: stepCount + 1,
        role: nextRole ?? "MG",
        approverId: actor.userId,
        decision: "REASSIGNED",
        comment: input.comment,
        decidedAt: new Date(),
      },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.reassigned",
      entity: "Request",
      entityId: id,
      before: {
        assignedApproverRole: current.assignedApproverRole,
        assignedApproverId: current.assignedApproverId,
      },
      after: {
        assignedApproverRole: updated.assignedApproverRole,
        assignedApproverId: updated.assignedApproverId,
        comment: input.comment,
      },
    });

    if (input.approverUserId) {
      await notifyUsers(tx, {
        userIds: [input.approverUserId],
        type: "APPROVAL_NEEDED",
        title: `Reassigned approval: ${current.number}`,
        message: `You were assigned to approve ${current.number}: ${input.comment}`,
        entity: "Request",
        entityId: id,
      });
    }

    return updated;
  });
}

export async function convertToPurchaseRequest(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  reason?: string,
) {
  if (!actor.roles.some((r) => ["SA", "IT", "ST"].includes(r))) {
    throw new HttpError(403, "forbidden", "You do not have permission");
  }

  return database.$transaction(async (tx) => {
    const current = await tx.request.findUnique({
      where: { id },
      include: {
        lines: true,
        requester: { select: { user: { select: { id: true } } } },
      },
    });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }
    if (!canTransitionRequestStatus(current.status, "AWAITING_PURCHASE")) {
      throw new HttpError(
        409,
        "invalid_request_status",
        `Cannot convert a request in ${current.status} status`,
      );
    }

    await tx.request.update({
      where: { id },
      data: { status: "AWAITING_PURCHASE" },
    });

    const prNumber = await nextRequestNumber(tx, "PRQ");
    const purchaseRequest = await tx.request.create({
      data: {
        number: prNumber,
        type: "PURCHASE",
        status: "SUBMITTED",
        requesterId: current.requesterId,
        departmentId: current.departmentId,
        convertedFromId: current.id,
        assignedApproverRole: "DH",
        reason:
          reason?.trim() ||
          `Purchase request converted from ${current.number} due to unavailable stock`,
        lines: {
          create: current.lines
            .filter((line) => line.fulfilledQuantity < line.quantity)
            .map((line) => ({
              itemId: line.itemId,
              quantity: line.quantity - line.fulfilledQuantity,
              estimatedCost: line.estimatedCost,
            })),
        },
        approvals: {
          create: {
            step: 1,
            role: "DH",
            decision: "PENDING",
          },
        },
      },
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: "request.converted_to_purchase",
      entity: "Request",
      entityId: current.id,
      after: {
        status: "AWAITING_PURCHASE",
        purchaseRequestId: purchaseRequest.id,
        purchaseRequestNumber: purchaseRequest.number,
      },
    });

    if (current.requester.user?.id) {
      await notifyUsers(tx, {
        userIds: [current.requester.user.id],
        type: "REQUEST_UPDATE",
        title: `Awaiting purchase: ${current.number}`,
        message: `${current.number} was converted to purchase request ${purchaseRequest.number}.`,
        entity: "Request",
        entityId: current.id,
      });
    }

    return purchaseRequest;
  });
}

export async function fulfilRequest(
  database: PrismaClient,
  actor: RequestActor,
  id: string,
  input: RequestFulfilInput,
) {
  if (!actor.roles.some((r) => ["SA", "IT", "ST"].includes(r))) {
    throw new HttpError(403, "forbidden", "You do not have permission");
  }

  if (input.markAwaitingPurchase) {
    return convertToPurchaseRequest(database, actor, id, input.reason);
  }

  return database.$transaction(async (tx) => {
    const current = await tx.request.findUnique({
      where: { id },
      include: {
        requester: {
          select: { id: true, name: true, user: { select: { id: true } } },
        },
        lines: {
          include: {
            item: {
              include: {
                category: {
                  include: { ownerRole: { select: { code: true } } },
                },
              },
            },
          },
        },
      },
    });
    if (!current) {
      throw new HttpError(404, "request_not_found", "Request not found");
    }
    if (!canTransitionRequestStatus(current.status, "FULFILLED")) {
      throw new HttpError(
        409,
        "invalid_request_status",
        `Cannot fulfil a request in ${current.status} status`,
      );
    }

    const dueAt = input.dueAt ? new Date(input.dueAt) : null;
    const planByLineId = new Map(
      (input.lines ?? []).map((entry) => [entry.lineId, entry]),
    );

    for (const line of current.lines) {
      const remaining = line.quantity - line.fulfilledQuantity;
      if (remaining <= 0) continue;

      const ownerCode = line.item.category.ownerRole.code;
      if (!actor.roles.includes("SA") && !actor.roles.includes(ownerCode)) {
        throw new HttpError(
          403,
          "forbidden",
          `Only ${ownerCode} or SA can fulfil '${line.item.name}'`,
        );
      }

      const plan = planByLineId.get(line.id);

      if (line.item.category.trackingType === "ASSET") {
        let assets;
        if (plan?.assetIds && plan.assetIds.length > 0) {
          assets = await tx.asset.findMany({
            where: {
              id: { in: plan.assetIds },
              itemId: line.itemId,
              status: "IN_STOCK",
            },
          });
          if (assets.length !== plan.assetIds.length) {
            throw new HttpError(
              409,
              "asset_unavailable",
              `One or more selected assets for '${line.item.name}' are unavailable`,
            );
          }
        } else {
          assets = await tx.asset.findMany({
            where: {
              itemId: line.itemId,
              status: "IN_STOCK",
              allocations: { none: { returnedAt: null } },
            },
            take: remaining,
            orderBy: { tag: "asc" },
          });
        }

        if (assets.length === 0) {
          throw new HttpError(
            409,
            "insufficient_stock",
            `No available asset in stock for '${line.item.name}'. Convert to purchase request instead.`,
          );
        }

        let issued = 0;
        for (const asset of assets) {
          if (issued >= remaining) break;
          if (line.item.category.hasStorage) {
            const prior = await tx.allocation.findFirst({
              where: { assetId: asset.id, returnedAt: { not: null } },
              orderBy: { returnedAt: "desc" },
            });
            if (
              prior &&
              (!asset.wipedAt || asset.wipedAt < prior.returnedAt!)
            ) {
              throw new HttpError(
                409,
                "wipe_required",
                `Asset ${asset.tag} requires a recorded data wipe before reissue`,
              );
            }
          }

          await tx.asset.update({
            where: { id: asset.id },
            data: { status: "ASSIGNED" },
          });
          await tx.allocation.create({
            data: {
              assetId: asset.id,
              quantity: 1,
              personId: current.requesterId,
              issuedById: actor.userId,
              dueAt,
            },
          });
          issued += 1;
        }

        await tx.requestLine.update({
          where: { id: line.id },
          data: { fulfilledQuantity: line.fulfilledQuantity + issued },
        });
      } else {
        await tx.$queryRaw`SELECT id FROM "items" WHERE id = ${line.itemId}::uuid FOR UPDATE`;
        const qty = Math.min(plan?.quantity ?? remaining, remaining);
        const availability = await getAvailableStockForItems(tx, [line.itemId]);
        const available = availability.get(line.itemId) ?? 0;
        if (available < qty) {
          throw new HttpError(
            409,
            "insufficient_stock",
            `Insufficient stock for '${line.item.name}' (available: ${available}, needed: ${qty})`,
          );
        }

        await tx.allocation.create({
          data: {
            itemId: line.itemId,
            quantity: qty,
            personId: current.requesterId,
            locationId: plan?.locationId ?? null,
            issuedById: actor.userId,
            dueAt,
          },
        });
        await tx.requestLine.update({
          where: { id: line.id },
          data: { fulfilledQuantity: line.fulfilledQuantity + qty },
        });
      }
    }

    const refreshedLines = await tx.requestLine.findMany({
      where: { requestId: id },
    });
    const allDone = refreshedLines.every(
      (line) => line.fulfilledQuantity >= line.quantity,
    );

    const updated = await tx.request.update({
      where: { id },
      data: allDone
        ? {
            status: "FULFILLED",
            fulfilledAt: new Date(),
            fulfilledById: actor.userId,
          }
        : {},
    });

    await writeAuditEntry(tx, {
      actorId: actor.userId,
      action: allDone ? "request.fulfilled" : "request.partially_fulfilled",
      entity: "Request",
      entityId: id,
      before: { status: current.status },
      after: { status: updated.status },
    });

    if (current.requester.user?.id) {
      await notifyUsers(tx, {
        userIds: [current.requester.user.id],
        type: "ASSIGNMENT",
        title: allDone
          ? `Request fulfilled: ${current.number}`
          : `Request partially fulfilled: ${current.number}`,
        message: `Items from ${current.number} have been issued. Please acknowledge receipt in My items.`,
        entity: "Request",
        entityId: id,
      });
    }

    return updated;
  });
}
