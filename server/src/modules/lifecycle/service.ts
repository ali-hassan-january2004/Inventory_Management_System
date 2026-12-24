import type {
  DesignationKitInput,
  DesignationKitUpdateInput,
  OnboardPersonInput,
  StartExitInput,
} from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";
import { notifyRoleCodes } from "../notifications/service.js";
import { nextRequestNumber } from "../requests/service.js";
import { buildClearancePdf } from "./pdf.js";

function startOfTodayUtc(now = new Date()): Date {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

export async function listKits(database: PrismaClient) {
  return database.designationKit.findMany({
    include: {
      lines: {
        include: {
          item: {
            select: {
              id: true,
              name: true,
              unit: true,
              category: { select: { name: true, trackingType: true } },
            },
          },
        },
      },
    },
    orderBy: { designation: "asc" },
  });
}

export async function createKit(
  database: PrismaClient,
  actorId: string,
  input: DesignationKitInput,
) {
  const itemIds = [...new Set(input.lines.map((l) => l.itemId))];
  const items = await database.item.findMany({
    where: { id: { in: itemIds }, isActive: true },
    select: { id: true },
  });
  if (items.length !== itemIds.length) {
    throw new HttpError(
      400,
      "invalid_item",
      "One or more kit items were not found or are inactive",
    );
  }

  return database.$transaction(async (tx) => {
    const kit = await tx.designationKit.create({
      data: {
        designation: input.designation,
        description: input.description ?? null,
        isActive: input.isActive,
        lines: {
          create: input.lines.map((line) => ({
            itemId: line.itemId,
            quantity: line.quantity,
          })),
        },
      },
      include: {
        lines: {
          include: {
            item: { select: { id: true, name: true, unit: true } },
          },
        },
      },
    });
    await writeAuditEntry(tx, {
      actorId,
      action: "designation_kit.created",
      entity: "DesignationKit",
      entityId: kit.id,
      after: { designation: kit.designation, lineCount: kit.lines.length },
    });
    return kit;
  });
}

export async function updateKit(
  database: PrismaClient,
  actorId: string,
  id: string,
  input: DesignationKitUpdateInput,
) {
  return database.$transaction(async (tx) => {
    const existing = await tx.designationKit.findUnique({ where: { id } });
    if (!existing) {
      throw new HttpError(404, "kit_not_found", "Designation kit not found");
    }

    if (input.lines) {
      const itemIds = [...new Set(input.lines.map((l) => l.itemId))];
      const items = await tx.item.findMany({
        where: { id: { in: itemIds }, isActive: true },
        select: { id: true },
      });
      if (items.length !== itemIds.length) {
        throw new HttpError(
          400,
          "invalid_item",
          "One or more kit items were not found or are inactive",
        );
      }
      await tx.designationKitLine.deleteMany({ where: { kitId: id } });
      await tx.designationKitLine.createMany({
        data: input.lines.map((line) => ({
          kitId: id,
          itemId: line.itemId,
          quantity: line.quantity,
        })),
      });
    }

    const updated = await tx.designationKit.update({
      where: { id },
      data: {
        ...(input.designation !== undefined
          ? { designation: input.designation }
          : {}),
        ...(input.description !== undefined
          ? { description: input.description }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      include: {
        lines: {
          include: {
            item: { select: { id: true, name: true, unit: true } },
          },
        },
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "designation_kit.updated",
      entity: "DesignationKit",
      entityId: id,
      after: { designation: updated.designation, isActive: updated.isActive },
    });
    return updated;
  });
}

/**
 * EMP-02: Create fulfilment tasks (approved request) from a designation kit when onboarding.
 */
export async function onboardPerson(
  database: PrismaClient,
  actorId: string,
  personId: string,
  input: OnboardPersonInput,
) {
  return database.$transaction(async (tx) => {
    const person = await tx.person.findUnique({ where: { id: personId } });
    if (!person) {
      throw new HttpError(404, "person_not_found", "Person not found");
    }

    let kit = null;
    if (input.kitId) {
      kit = await tx.designationKit.findUnique({
        where: { id: input.kitId },
        include: {
          lines: {
            include: {
              item: {
                select: {
                  name: true,
                  category: {
                    select: { ownerRole: { select: { code: true } } },
                  },
                },
              },
            },
          },
        },
      });
    } else if (person.designation) {
      kit = await tx.designationKit.findFirst({
        where: {
          designation: { equals: person.designation, mode: "insensitive" },
          isActive: true,
        },
        include: {
          lines: {
            include: {
              item: {
                select: {
                  name: true,
                  category: {
                    select: { ownerRole: { select: { code: true } } },
                  },
                },
              },
            },
          },
        },
      });
    }

    if (!kit || kit.lines.length === 0) {
      throw new HttpError(
        404,
        "kit_not_found",
        "No active designation kit found for this person",
      );
    }

    const number = await nextRequestNumber(tx, "REQ");
    const request = await tx.request.create({
      data: {
        number,
        type: "ITEM",
        status: "APPROVED",
        requesterId: person.id,
        departmentId: person.departmentId,
        sourceTag: "onboarding",
        reason:
          input.notes?.trim() ||
          `Onboarding kit fulfilment (${kit.designation}) for ${person.name}`,
        lines: {
          create: kit.lines.map((line) => ({
            itemId: line.itemId,
            quantity: line.quantity,
          })),
        },
        approvals: {
          create: {
            step: 1,
            role: "HR",
            approverId: actorId,
            decision: "APPROVED",
            comment: `Auto-approved from onboarding kit '${kit.designation}'`,
            decidedAt: new Date(),
          },
        },
      },
      include: {
        lines: {
          include: {
            item: { select: { id: true, name: true, unit: true } },
          },
        },
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "person.onboarded",
      entity: "Person",
      entityId: person.id,
      after: {
        kitId: kit.id,
        designation: kit.designation,
        requestId: request.id,
        requestNumber: request.number,
      },
    });

    const ownerRoles = [
      ...new Set(kit.lines.map((line) => line.item.category.ownerRole.code)),
    ];
    await notifyRoleCodes(
      tx,
      ownerRoles.length > 0 ? ownerRoles : ["IT", "ST"],
      {
        type: "ONBOARDING",
        title: `Onboarding kit: ${person.name}`,
        message: `Fulfilment task ${request.number} created from kit '${kit.designation}'.`,
        entity: "Request",
        entityId: request.id,
      },
    );

    return { kit: { id: kit.id, designation: kit.designation }, request };
  });
}

async function disableUserLoginTx(
  tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0],
  personId: string,
  now: Date,
) {
  const user = await tx.user.findUnique({ where: { personId } });
  if (!user) return null;
  if (user.status !== "DISABLED") {
    await tx.user.update({
      where: { id: user.id },
      data: { status: "DISABLED" },
    });
  }
  await tx.session.deleteMany({ where: { userId: user.id } });
  return now;
}

/**
 * EMP-03 / EMP-05: Initiate exit clearance for a person and disable login if exit date is due.
 */
export async function startExit(
  database: PrismaClient,
  actorId: string,
  personId: string,
  input: StartExitInput,
) {
  const exitDate = new Date(`${input.exitDate}T00:00:00.000Z`);
  const today = startOfTodayUtc();

  return database.$transaction(async (tx) => {
    const person = await tx.person.findUnique({ where: { id: personId } });
    if (!person) {
      throw new HttpError(404, "person_not_found", "Person not found");
    }

    const existing = await tx.exitClearance.findUnique({ where: { personId } });
    if (existing?.status === "COMPLETED") {
      throw new HttpError(
        409,
        "clearance_already_completed",
        "Exit clearance is already completed for this person",
      );
    }

    const shouldDisableNow = exitDate <= today;
    const disabledAt = shouldDisableNow
      ? await disableUserLoginTx(tx, personId, new Date())
      : null;

    await tx.person.update({
      where: { id: personId },
      data: { endDate: exitDate },
    });

    const clearance = existing
      ? await tx.exitClearance.update({
          where: { id: existing.id },
          data: {
            exitDate,
            notes: input.notes ?? existing.notes,
            ...(disabledAt && !existing.loginDisabledAt
              ? { loginDisabledAt: disabledAt }
              : {}),
          },
        })
      : await tx.exitClearance.create({
          data: {
            personId,
            exitDate,
            status: "PENDING",
            notes: input.notes ?? null,
            initiatedById: actorId,
            loginDisabledAt: disabledAt,
          },
        });

    await writeAuditEntry(tx, {
      actorId,
      action: existing ? "exit.updated" : "exit.initiated",
      entity: "ExitClearance",
      entityId: clearance.id,
      after: {
        personId,
        exitDate: input.exitDate,
        loginDisabled: Boolean(clearance.loginDisabledAt),
      },
    });

    await notifyRoleCodes(tx, ["IT", "ST", "HR"], {
      type: "EXIT",
      title: `Exit clearance started: ${person.name}`,
      message: `Exit date ${input.exitDate}. Return or resolve all held items before completing clearance.`,
      entity: "Person",
      entityId: personId,
      excludeUserId: actorId,
    });

    return clearance;
  });
}

export function evaluateClearanceItems(
  allocations: Array<{
    id: string;
    quantity: number;
    returnedQuantity: number;
    returnedAt: Date | null;
    returnCondition: string | null;
    lossReportedAt: Date | null;
    lossDhApprovedAt: Date | null;
    lossOpsApprovedAt: Date | null;
    asset: { id: string; tag: string; item: { name: string } } | null;
    item: {
      id: string;
      name: string;
      category: { returnable: boolean };
    } | null;
  }>,
) {
  const unresolvedAssets: Array<{
    allocationId: string;
    assetId: string;
    tag: string;
    itemName: string;
    quantity: number;
    status: string;
  }> = [];
  const unresolvedQuantities: Array<{
    allocationId: string;
    itemId: string;
    itemName: string;
    quantity: number;
    status: string;
  }> = [];
  const resolvedItems: Array<{
    allocationId: string;
    label: string;
    quantity: number;
    resolution: string;
  }> = [];

  for (const alloc of allocations) {
    const lossApproved = Boolean(
      alloc.lossDhApprovedAt && alloc.lossOpsApprovedAt,
    );
    const label = alloc.asset
      ? `${alloc.asset.tag} · ${alloc.asset.item.name}`
      : (alloc.item?.name ?? "Item");

    if (alloc.returnedAt || lossApproved) {
      resolvedItems.push({
        allocationId: alloc.id,
        label,
        quantity: alloc.quantity,
        resolution: lossApproved
          ? "Approved lost"
          : `Returned (${alloc.returnCondition ?? "OK"})`,
      });
      continue;
    }

    const remainingQty = Math.max(0, alloc.quantity - alloc.returnedQuantity);
    if (alloc.asset) {
      unresolvedAssets.push({
        allocationId: alloc.id,
        assetId: alloc.asset.id,
        tag: alloc.asset.tag,
        itemName: alloc.asset.item.name,
        quantity: 1,
        status: alloc.lossReportedAt ? "LOSS_PENDING_APPROVAL" : "HELD",
      });
    } else if (
      alloc.item &&
      alloc.item.category.returnable &&
      remainingQty > 0
    ) {
      unresolvedQuantities.push({
        allocationId: alloc.id,
        itemId: alloc.item.id,
        itemName: alloc.item.name,
        quantity: remainingQty,
        status: alloc.lossReportedAt ? "LOSS_PENDING_APPROVAL" : "HELD",
      });
    } else if (alloc.item) {
      resolvedItems.push({
        allocationId: alloc.id,
        label,
        quantity: alloc.quantity,
        resolution: "Consumable (non-returnable)",
      });
    }
  }

  return {
    unresolvedAssets,
    unresolvedQuantities,
    licenses: [] as Array<{ id: string; name: string; status: string }>,
    resolvedItems,
    canComplete:
      unresolvedAssets.length === 0 && unresolvedQuantities.length === 0,
  };
}

export async function getClearance(database: PrismaClient, personId: string) {
  const person = await database.person.findUnique({
    where: { id: personId },
    include: {
      department: { select: { id: true, name: true } },
      exitClearance: true,
      user: { select: { id: true, email: true, status: true } },
    },
  });
  if (!person) {
    throw new HttpError(404, "person_not_found", "Person not found");
  }

  const allocations = await database.allocation.findMany({
    where: { personId },
    include: {
      asset: {
        select: { id: true, tag: true, item: { select: { name: true } } },
      },
      item: {
        select: {
          id: true,
          name: true,
          category: { select: { returnable: true } },
        },
      },
    },
    orderBy: { issuedAt: "desc" },
  });

  const checklist = evaluateClearanceItems(allocations);
  return {
    person: {
      id: person.id,
      employeeCode: person.employeeCode,
      name: person.name,
      designation: person.designation,
      departmentName: person.department?.name ?? null,
      status: person.status,
      endDate: person.endDate,
      userStatus: person.user?.status ?? null,
    },
    clearance: person.exitClearance,
    ...checklist,
  };
}

/**
 * EMP-04, BR-06, AC-08: Blocks completion while any asset or returnable item remains unresolved.
 */
export async function completeClearance(
  database: PrismaClient,
  actorId: string,
  personId: string,
  notes?: string,
) {
  return database.$transaction(async (tx) => {
    const person = await tx.person.findUnique({
      where: { id: personId },
      include: { exitClearance: true },
    });
    if (!person) {
      throw new HttpError(404, "person_not_found", "Person not found");
    }
    if (!person.exitClearance) {
      throw new HttpError(
        404,
        "clearance_not_started",
        "Start exit clearance before attempting to complete it",
      );
    }
    if (person.exitClearance.status === "COMPLETED") {
      return person.exitClearance;
    }

    const allocations = await tx.allocation.findMany({
      where: { personId },
      include: {
        asset: {
          select: { id: true, tag: true, item: { select: { name: true } } },
        },
        item: {
          select: {
            id: true,
            name: true,
            category: { select: { returnable: true } },
          },
        },
      },
    });
    const checklist = evaluateClearanceItems(allocations);
    if (!checklist.canComplete) {
      const pending =
        checklist.unresolvedAssets.length +
        checklist.unresolvedQuantities.length;
      throw new HttpError(
        409,
        "clearance_blocked",
        `Clearance cannot be completed while ${pending} item(s) remain unreturned or unapproved as lost`,
      );
    }

    const now = new Date();
    const disabledAt = await disableUserLoginTx(tx, personId, now);

    await tx.person.update({
      where: { id: personId },
      data: { status: "INACTIVE" },
    });

    const updated = await tx.exitClearance.update({
      where: { id: person.exitClearance.id },
      data: {
        status: "COMPLETED",
        completedById: actorId,
        completedAt: now,
        loginDisabledAt: person.exitClearance.loginDisabledAt ?? disabledAt,
        notes: notes ?? person.exitClearance.notes,
      },
    });

    await writeAuditEntry(tx, {
      actorId,
      action: "exit.completed",
      entity: "ExitClearance",
      entityId: updated.id,
      before: { status: "PENDING" },
      after: { status: "COMPLETED", completedAt: now.toISOString() },
    });

    return updated;
  });
}

export async function generateClearancePdf(
  database: PrismaClient,
  personId: string,
): Promise<{ fileName: string; buffer: Buffer }> {
  const details = await getClearance(database, personId);
  const unresolvedItems = [
    ...details.unresolvedAssets.map((a) => ({
      label: `${a.tag} · ${a.itemName}`,
      quantity: a.quantity,
      status: a.status,
    })),
    ...details.unresolvedQuantities.map((q) => ({
      label: q.itemName,
      quantity: q.quantity,
      status: q.status,
    })),
  ];

  const buffer = buildClearancePdf({
    employeeCode: details.person.employeeCode,
    name: details.person.name,
    departmentName: details.person.departmentName,
    designation: details.person.designation,
    exitDate: details.clearance
      ? details.clearance.exitDate.toISOString().slice(0, 10)
      : details.person.endDate
        ? details.person.endDate.toISOString().slice(0, 10)
        : "Not scheduled",
    status: details.clearance?.status ?? "PENDING",
    completedAt: details.clearance?.completedAt
      ? details.clearance.completedAt.toISOString().slice(0, 10)
      : null,
    loginDisabledAt: details.clearance?.loginDisabledAt
      ? details.clearance.loginDisabledAt.toISOString().slice(0, 10)
      : null,
    unresolvedItems,
    resolvedItems: details.resolvedItems,
    notes: details.clearance?.notes ?? null,
  });

  const safeCode = details.person.employeeCode.replace(/[^A-Za-z0-9_-]/g, "_");
  return {
    fileName: `clearance_${safeCode}.pdf`,
    buffer,
  };
}

/**
 * EMP-05: Scheduled job to disable logins on exit date even if clearance is still pending.
 */
export async function disableDueExitLogins(
  database: PrismaClient,
  now = new Date(),
) {
  const today = startOfTodayUtc(now);
  const due = await database.exitClearance.findMany({
    where: {
      exitDate: { lte: today },
      loginDisabledAt: null,
    },
    select: { id: true, personId: true },
  });

  let disabledCount = 0;
  for (const record of due) {
    await database.$transaction(async (tx) => {
      const disabledAt = await disableUserLoginTx(tx, record.personId, now);
      if (disabledAt) {
        await tx.exitClearance.update({
          where: { id: record.id },
          data: { loginDisabledAt: disabledAt },
        });
        await writeAuditEntry(tx, {
          action: "exit.login_disabled",
          entity: "ExitClearance",
          entityId: record.id,
          after: {
            personId: record.personId,
            disabledAt: disabledAt.toISOString(),
          },
        });
        disabledCount += 1;
      }
    });
  }

  return { disabledCount };
}
