import type {
  DashboardQuery,
  ExpiriesQuery,
  HoldingsQuery,
  IdleAssetsQuery,
  StockLedgerReportQuery,
} from "@ims/shared";
import * as xlsx from "xlsx";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { getAssetHistory as getCoreAssetHistory } from "../assets/service.js";

export type ReportActor = {
  userId: string;
  roles: string[];
};

export type ActorScope = {
  userId: string;
  personId: string;
  roles: string[];
  departmentIds: string[];
  holdingsScope: "all" | "department" | "own";
  canViewAllAssets: boolean;
  canViewIdleAssets: boolean;
  canViewStock: boolean;
  canViewPendingLoss: boolean;
  canViewAudit: boolean;
  canViewAssetValue: boolean;
};

function hasAny(roles: string[], allowed: string[]): boolean {
  return allowed.some((role) => roles.includes(role));
}

export async function resolveActorScope(
  database: PrismaClient,
  actor: ReportActor,
): Promise<ActorScope> {
  const user = await database.user.findUnique({
    where: { id: actor.userId },
    select: {
      personId: true,
      person: {
        select: {
          departmentId: true,
          headedDepartments: { select: { id: true } },
        },
      },
    },
  });
  if (!user) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }

  const departmentIds = new Set<string>();
  if (user.person.departmentId) departmentIds.add(user.person.departmentId);
  for (const dept of user.person.headedDepartments) {
    departmentIds.add(dept.id);
  }

  const roles = actor.roles;
  const canSeeAllHoldings = hasAny(roles, ["SA", "IT", "ST", "HR", "MG", "AU"]);
  const canSeeDeptHoldings = hasAny(roles, ["DH"]);
  const holdingsScope: ActorScope["holdingsScope"] = canSeeAllHoldings
    ? "all"
    : canSeeDeptHoldings
      ? "department"
      : "own";

  return {
    userId: actor.userId,
    personId: user.personId,
    roles,
    departmentIds: [...departmentIds],
    holdingsScope,
    canViewAllAssets: hasAny(roles, [
      "SA",
      "IT",
      "ST",
      "HR",
      "PR",
      "FN",
      "MG",
      "AU",
    ]),
    canViewIdleAssets: hasAny(roles, ["SA", "IT", "ST", "FN", "MG", "AU"]),
    canViewStock: hasAny(roles, [
      "SA",
      "IT",
      "ST",
      "DH",
      "PR",
      "FN",
      "MG",
      "AU",
    ]),
    canViewPendingLoss: hasAny(roles, ["SA", "IT", "ST", "DH", "MG", "AU"]),
    canViewAudit: hasAny(roles, ["SA", "AU"]),
    canViewAssetValue: hasAny(roles, ["SA", "IT", "ST", "FN", "MG", "AU"]),
  };
}

function allocationScopeWhere(scope: ActorScope): Prisma.AllocationWhereInput {
  if (scope.holdingsScope === "all") return {};
  if (scope.holdingsScope === "department") {
    return {
      OR: [
        { personId: scope.personId },
        ...(scope.departmentIds.length > 0
          ? [
              { departmentId: { in: scope.departmentIds } },
              { person: { departmentId: { in: scope.departmentIds } } },
            ]
          : []),
      ],
    };
  }
  return { personId: scope.personId };
}

function assetScopeWhere(scope: ActorScope): Prisma.AssetWhereInput {
  if (scope.canViewAllAssets) return {};
  if (hasAny(scope.roles, ["DH"])) {
    return {
      allocations: {
        some: {
          returnedAt: null,
          OR: [
            { personId: scope.personId },
            ...(scope.departmentIds.length > 0
              ? [
                  { departmentId: { in: scope.departmentIds } },
                  { person: { departmentId: { in: scope.departmentIds } } },
                ]
              : []),
          ],
        },
      },
    };
  }
  return {
    allocations: {
      some: {
        returnedAt: null,
        personId: scope.personId,
      },
    },
  };
}

function paginate<T>(items: T[], page: number, limit: number) {
  const skip = (page - 1) * limit;
  return {
    items: items.slice(skip, skip + limit),
    page,
    limit,
    total: items.length,
  };
}

function msToDays(ms: number): number {
  return Math.floor(ms / (24 * 60 * 60 * 1000));
}

function daysUntil(date: Date, now: Date): number {
  const startOfToday = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
  );
  const target = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
  );
  return Math.ceil((target - startOfToday) / (24 * 60 * 60 * 1000));
}

function expiryBucket(
  daysRemaining: number,
): "expired" | "7d" | "30d" | "60d" | "later" {
  if (daysRemaining < 0) return "expired";
  if (daysRemaining <= 7) return "7d";
  if (daysRemaining <= 30) return "30d";
  if (daysRemaining <= 60) return "60d";
  return "later";
}

export async function getDashboardSummary(
  database: PrismaClient,
  scope: ActorScope,
  query: DashboardQuery,
) {
  const now = new Date();
  const assetWhere = assetScopeWhere(scope);
  const allocScope = allocationScopeWhere(scope);

  const [totalAssets, statusCounts, valueAgg, activeAllocations] =
    await Promise.all([
      database.asset.count({ where: assetWhere }),
      database.asset.groupBy({
        by: ["status"],
        where: assetWhere,
        _count: true,
      }),
      scope.canViewAssetValue
        ? database.asset.aggregate({
            where: assetWhere,
            _sum: { cost: true },
          })
        : Promise.resolve({ _sum: { cost: null } }),
      database.allocation.count({
        where: { ...allocScope, returnedAt: null, lossReportedAt: null },
      }),
    ]);

  const assetsByStatus: Record<string, number> = {
    IN_STOCK: 0,
    ASSIGNED: 0,
    UNDER_REPAIR: 0,
    LOST: 0,
    RETIRED: 0,
    DISPOSED: 0,
  };
  for (const row of statusCounts) {
    assetsByStatus[row.status] = row._count;
  }

  const idleResult = scope.canViewIdleAssets
    ? await getIdleAssets(database, {
        idleDays: query.idleDays,
        page: 1,
        limit: 5,
      })
    : null;

  const lowStockResult = scope.canViewStock
    ? await getLowStock(database, { page: 1, limit: 5 })
    : null;

  const pendingLossResult = scope.canViewPendingLoss
    ? await getPendingApprovals(database, scope, { page: 1, limit: 5 })
    : null;

  const pendingAcknowledgements = await database.allocation.findMany({
    where: {
      ...allocScope,
      returnedAt: null,
      lossReportedAt: null,
      acknowledgedAt: null,
    },
    include: {
      asset: {
        select: { id: true, tag: true, item: { select: { name: true } } },
      },
      item: { select: { id: true, name: true } },
      person: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
    },
    orderBy: { issuedAt: "asc" },
    take: 5,
  });

  const pendingAcknowledgementCount = await database.allocation.count({
    where: {
      ...allocScope,
      returnedAt: null,
      lossReportedAt: null,
      acknowledgedAt: null,
    },
  });

  const expiriesResult = await getAssetExpiries(database, scope, {
    days: query.expiryDays,
    page: 1,
    limit: 5,
  });

  const recentAuditLogs = scope.canViewAudit
    ? await database.auditLog.findMany({
        orderBy: { at: "desc" },
        take: 8,
        include: {
          actor: { include: { person: { select: { name: true } } } },
        },
      })
    : null;

  return {
    scope: scope.holdingsScope,
    totalAssets,
    assetsByStatus,
    totalValue:
      scope.canViewAssetValue && valueAgg._sum.cost
        ? Number(valueAgg._sum.cost)
        : null,
    activeAllocations,
    idleAssets: idleResult
      ? {
          count: idleResult.total,
          thresholdDays: query.idleDays,
          items: idleResult.items,
        }
      : null,
    lowStock: lowStockResult
      ? {
          count: lowStockResult.total,
          items: lowStockResult.items,
        }
      : null,
    pendingLossApprovals: pendingLossResult
      ? {
          count: pendingLossResult.total,
          items: pendingLossResult.items,
        }
      : null,
    pendingAcknowledgements: {
      count: pendingAcknowledgementCount,
      items: pendingAcknowledgements.map((row) => ({
        id: row.id,
        label: row.asset
          ? `${row.asset.tag} · ${row.asset.item.name}`
          : (row.item?.name ?? "Item"),
        quantity: row.quantity - row.returnedQuantity,
        holderName: row.person?.name ?? row.department?.name ?? "Unassigned",
        issuedAt: row.issuedAt,
        dueAt: row.dueAt,
        overdue: Boolean(row.dueAt && row.dueAt < now),
      })),
    },
    expiringWarranties: {
      count: expiriesResult.total,
      days: query.expiryDays,
      items: expiriesResult.items,
    },
    recentAuditLogs: recentAuditLogs
      ? recentAuditLogs.map((log) => ({
          id: log.id,
          actorName: log.actor?.person.name ?? "System",
          action: log.action,
          entity: log.entity,
          entityId: log.entityId,
          at: log.at,
        }))
      : null,
  };
}

export type HoldingLine = {
  allocationId: string;
  type: "ASSET" | "QUANTITY";
  assetId: string | null;
  tag: string | null;
  itemName: string;
  categoryName: string;
  quantity: number;
  holderType: "PERSON" | "DEPARTMENT";
  personId: string | null;
  employeeCode: string | null;
  personName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  locationName: string | null;
  issuedAt: Date;
  dueAt: Date | null;
  acknowledgedAt: Date | null;
  overdue: boolean;
};

export async function getHoldings(
  database: PrismaClient,
  scope: ActorScope,
  query: HoldingsQuery,
) {
  const now = new Date();
  const scopeWhere = allocationScopeWhere(scope);

  const andClauses: Prisma.AllocationWhereInput[] = [
    scopeWhere,
    { returnedAt: null, lossReportedAt: null },
  ];
  if (query.personId) andClauses.push({ personId: query.personId });
  if (query.departmentId) {
    andClauses.push({
      OR: [
        { departmentId: query.departmentId },
        { person: { departmentId: query.departmentId } },
      ],
    });
  }
  if (query.search) {
    const term = query.search;
    andClauses.push({
      OR: [
        { asset: { tag: { contains: term, mode: "insensitive" } } },
        { asset: { item: { name: { contains: term, mode: "insensitive" } } } },
        { item: { name: { contains: term, mode: "insensitive" } } },
        { person: { name: { contains: term, mode: "insensitive" } } },
        { person: { employeeCode: { contains: term, mode: "insensitive" } } },
        { department: { name: { contains: term, mode: "insensitive" } } },
      ],
    });
  }

  const allocations = await database.allocation.findMany({
    where: { AND: andClauses },
    include: {
      asset: {
        include: {
          item: { include: { category: { select: { name: true } } } },
          location: { select: { name: true } },
        },
      },
      item: { include: { category: { select: { name: true } } } },
      person: {
        include: { department: { select: { id: true, name: true } } },
      },
      department: { select: { id: true, name: true } },
      location: { select: { name: true } },
    },
    orderBy: [{ issuedAt: "desc" }],
  });

  const lines: HoldingLine[] = allocations.map((alloc) => {
    const isAsset = Boolean(alloc.asset);
    const holderDept = alloc.department ?? alloc.person?.department ?? null;
    const activeQty = isAsset
      ? 1
      : Math.max(0, alloc.quantity - alloc.returnedQuantity);

    return {
      allocationId: alloc.id,
      type: isAsset ? "ASSET" : "QUANTITY",
      assetId: alloc.asset?.id ?? null,
      tag: alloc.asset?.tag ?? null,
      itemName: alloc.asset?.item.name ?? alloc.item?.name ?? "Unknown item",
      categoryName:
        alloc.asset?.item.category.name ??
        alloc.item?.category.name ??
        "Uncategorised",
      quantity: activeQty,
      holderType: alloc.person ? "PERSON" : "DEPARTMENT",
      personId: alloc.person?.id ?? null,
      employeeCode: alloc.person?.employeeCode ?? null,
      personName: alloc.person?.name ?? null,
      departmentId: holderDept?.id ?? null,
      departmentName: holderDept?.name ?? null,
      locationName: alloc.asset?.location?.name ?? alloc.location?.name ?? null,
      issuedAt: alloc.issuedAt,
      dueAt: alloc.dueAt,
      acknowledgedAt: alloc.acknowledgedAt,
      overdue: Boolean(alloc.dueAt && alloc.dueAt < now),
    };
  });

  if (query.groupBy === "person") {
    const grouped = new Map<
      string,
      {
        key: string;
        personId: string | null;
        employeeCode: string | null;
        name: string;
        departmentName: string | null;
        assetCount: number;
        quantityTotal: number;
        items: HoldingLine[];
      }
    >();
    for (const line of lines) {
      const key = line.personId ?? `dept:${line.departmentId ?? "none"}`;
      const existing = grouped.get(key) ?? {
        key,
        personId: line.personId,
        employeeCode: line.employeeCode,
        name:
          line.personName ??
          `${line.departmentName ?? "Unassigned"} (Department)`,
        departmentName: line.departmentName,
        assetCount: 0,
        quantityTotal: 0,
        items: [],
      };
      if (line.type === "ASSET") existing.assetCount += 1;
      else existing.quantityTotal += line.quantity;
      existing.items.push(line);
      grouped.set(key, existing);
    }
    const groups = [...grouped.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return {
      groupBy: "person" as const,
      ...paginate(groups, query.page, query.limit),
    };
  }

  if (query.groupBy === "department") {
    const grouped = new Map<
      string,
      {
        key: string;
        departmentId: string | null;
        name: string;
        assetCount: number;
        quantityTotal: number;
        items: HoldingLine[];
      }
    >();
    for (const line of lines) {
      const key = line.departmentId ?? "unassigned";
      const existing = grouped.get(key) ?? {
        key,
        departmentId: line.departmentId,
        name: line.departmentName ?? "Unassigned department",
        assetCount: 0,
        quantityTotal: 0,
        items: [],
      };
      if (line.type === "ASSET") existing.assetCount += 1;
      else existing.quantityTotal += line.quantity;
      existing.items.push(line);
      grouped.set(key, existing);
    }
    const groups = [...grouped.values()].sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    return {
      groupBy: "department" as const,
      ...paginate(groups, query.page, query.limit),
    };
  }

  return {
    groupBy: "all" as const,
    ...paginate(lines, query.page, query.limit),
  };
}

export async function generateHoldingsExcel(
  database: PrismaClient,
  scope: ActorScope,
  query: HoldingsQuery,
): Promise<Buffer> {
  const flatResult = await getHoldings(database, scope, {
    ...query,
    groupBy: "all",
    page: 1,
    limit: 10000,
  });

  const rows = (flatResult.items as HoldingLine[]).map((line) => ({
    Type: line.type,
    "Asset Tag": line.tag ?? "",
    Item: line.itemName,
    Category: line.categoryName,
    Quantity: line.quantity,
    "Holder Type": line.holderType,
    "Employee Code": line.employeeCode ?? "",
    Person: line.personName ?? "",
    Department: line.departmentName ?? "",
    Location: line.locationName ?? "",
    "Issued At": line.issuedAt.toISOString().slice(0, 10),
    "Due At": line.dueAt ? line.dueAt.toISOString().slice(0, 10) : "",
    Acknowledged: line.acknowledgedAt ? "Yes" : "Pending",
    Overdue: line.overdue ? "Yes" : "No",
  }));

  const workbook = xlsx.utils.book_new();
  const worksheet = xlsx.utils.json_to_sheet(rows);
  xlsx.utils.book_append_sheet(workbook, worksheet, "Holdings");
  return xlsx.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export async function getIdleAssets(
  database: PrismaClient,
  query: IdleAssetsQuery,
) {
  const now = new Date();
  const cutoff = new Date(now.getTime() - query.idleDays * 24 * 60 * 60 * 1000);
  const where: Prisma.AssetWhereInput = {
    status: "IN_STOCK",
    updatedAt: { lte: cutoff },
    allocations: { none: { returnedAt: null } },
    ...(query.search
      ? {
          OR: [
            { tag: { contains: query.search, mode: "insensitive" } },
            { serial: { contains: query.search, mode: "insensitive" } },
            { item: { name: { contains: query.search, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [assets, total] = await Promise.all([
    database.asset.findMany({
      where,
      include: {
        item: {
          select: {
            id: true,
            name: true,
            category: { select: { name: true } },
          },
        },
        location: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "asc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.asset.count({ where }),
  ]);

  return {
    items: assets.map((asset) => ({
      id: asset.id,
      tag: asset.tag,
      serial: asset.serial,
      itemName: asset.item.name,
      categoryName: asset.item.category.name,
      locationName: asset.location?.name ?? null,
      status: asset.status,
      since: asset.updatedAt,
      idleDays: msToDays(now.getTime() - asset.updatedAt.getTime()),
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getLowStock(
  database: PrismaClient,
  query: { page: number; limit: number; search?: string },
) {
  const [groups, quantityItems, locations] = await Promise.all([
    database.stockMovement.groupBy({
      by: ["itemId", "locationId"],
      _sum: { quantity: true },
    }),
    database.item.findMany({
      where: {
        isActive: true,
        category: { trackingType: "QUANTITY" },
        ...(query.search
          ? { name: { contains: query.search, mode: "insensitive" } }
          : {}),
      },
      select: {
        id: true,
        name: true,
        unit: true,
        reorderLevel: true,
        category: { select: { name: true } },
      },
    }),
    database.location.findMany({ select: { id: true, name: true } }),
  ]);

  const itemById = new Map(quantityItems.map((item) => [item.id, item]));
  const locationById = new Map(locations.map((loc) => [loc.id, loc.name]));
  const itemsWithMovements = new Set<string>();

  const lowRows: Array<{
    itemId: string;
    itemName: string;
    categoryName: string;
    unit: string;
    locationId: string | null;
    locationName: string | null;
    balance: number;
    reorderLevel: number;
  }> = [];

  for (const group of groups) {
    const item = itemById.get(group.itemId);
    if (!item) continue;
    itemsWithMovements.add(item.id);
    const balance = group._sum.quantity ?? 0;
    if (balance <= item.reorderLevel) {
      lowRows.push({
        itemId: item.id,
        itemName: item.name,
        categoryName: item.category.name,
        unit: item.unit,
        locationId: group.locationId,
        locationName: locationById.get(group.locationId) ?? null,
        balance,
        reorderLevel: item.reorderLevel,
      });
    }
  }

  for (const item of quantityItems) {
    if (!itemsWithMovements.has(item.id) && item.reorderLevel > 0) {
      lowRows.push({
        itemId: item.id,
        itemName: item.name,
        categoryName: item.category.name,
        unit: item.unit,
        locationId: null,
        locationName: null,
        balance: 0,
        reorderLevel: item.reorderLevel,
      });
    }
  }

  lowRows.sort(
    (a, b) => a.balance - b.balance || a.itemName.localeCompare(b.itemName),
  );
  return paginate(lowRows, query.page, query.limit);
}

export async function getPendingApprovals(
  database: PrismaClient,
  scope: ActorScope,
  query: { page: number; limit: number; search?: string },
) {
  const andClauses: Prisma.AllocationWhereInput[] = [
    { lossReportedAt: { not: null } },
    {
      OR: [{ lossDhApprovedAt: null }, { lossOpsApprovedAt: null }],
    },
  ];

  if (!hasAny(scope.roles, ["SA", "IT", "ST", "MG", "AU"])) {
    andClauses.push(allocationScopeWhere(scope));
  }
  if (query.search) {
    andClauses.push({
      OR: [
        { asset: { tag: { contains: query.search, mode: "insensitive" } } },
        { item: { name: { contains: query.search, mode: "insensitive" } } },
        { person: { name: { contains: query.search, mode: "insensitive" } } },
        { lossNote: { contains: query.search, mode: "insensitive" } },
      ],
    });
  }

  const where: Prisma.AllocationWhereInput = { AND: andClauses };
  const [rows, total] = await Promise.all([
    database.allocation.findMany({
      where,
      include: {
        asset: {
          select: { id: true, tag: true, item: { select: { name: true } } },
        },
        item: { select: { id: true, name: true } },
        person: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { lossReportedAt: "asc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.allocation.count({ where }),
  ]);

  return {
    items: rows.map((row) => ({
      id: row.id,
      kind: "LOSS_APPROVAL" as const,
      label: row.asset
        ? `${row.asset.tag} · ${row.asset.item.name}`
        : (row.item?.name ?? "Item"),
      holderName: row.person?.name ?? row.department?.name ?? "Unassigned",
      lossNote: row.lossNote,
      lossReportedAt: row.lossReportedAt,
      dhApproved: Boolean(row.lossDhApprovedAt),
      opsApproved: Boolean(row.lossOpsApprovedAt),
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getAssetExpiries(
  database: PrismaClient,
  scope: ActorScope,
  query: ExpiriesQuery,
) {
  const now = new Date();
  const soon = new Date(now.getTime() + query.days * 24 * 60 * 60 * 1000);
  const where: Prisma.AssetWhereInput = {
    AND: [
      assetScopeWhere(scope),
      {
        warrantyEnd: { not: null, lte: soon },
        status: { notIn: ["RETIRED", "DISPOSED"] },
      },
      ...(query.search
        ? [
            {
              OR: [
                {
                  tag: { contains: query.search, mode: "insensitive" as const },
                },
                {
                  item: {
                    name: {
                      contains: query.search,
                      mode: "insensitive" as const,
                    },
                  },
                },
              ],
            },
          ]
        : []),
    ],
  };

  const [assets, total] = await Promise.all([
    database.asset.findMany({
      where,
      include: {
        item: {
          select: {
            id: true,
            name: true,
            category: { select: { name: true } },
          },
        },
        location: { select: { id: true, name: true } },
      },
      orderBy: { warrantyEnd: "asc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.asset.count({ where }),
  ]);

  return {
    items: assets.map((asset) => {
      const remaining = asset.warrantyEnd
        ? daysUntil(asset.warrantyEnd, now)
        : 0;
      return {
        id: asset.id,
        tag: asset.tag,
        itemName: asset.item.name,
        categoryName: asset.item.category.name,
        locationName: asset.location?.name ?? null,
        status: asset.status,
        warrantyEnd: asset.warrantyEnd,
        daysRemaining: remaining,
        bucket: expiryBucket(remaining),
      };
    }),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getStockLedger(
  database: PrismaClient,
  query: StockLedgerReportQuery,
) {
  const where: Prisma.StockMovementWhereInput = {
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.locationId ? { locationId: query.locationId } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...(query.search
      ? {
          OR: [
            { item: { name: { contains: query.search, mode: "insensitive" } } },
            {
              location: {
                name: { contains: query.search, mode: "insensitive" },
              },
            },
            { reason: { contains: query.search, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const [movements, total] = await Promise.all([
    database.stockMovement.findMany({
      where,
      include: {
        item: { select: { id: true, name: true, unit: true } },
        location: { select: { id: true, name: true } },
        actor: { include: { person: { select: { name: true } } } },
      },
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.stockMovement.count({ where }),
  ]);

  return {
    items: movements.map((m) => ({
      id: m.id,
      itemId: m.itemId,
      itemName: m.item.name,
      unit: m.item.unit,
      locationId: m.locationId,
      locationName: m.location.name,
      type: m.type,
      quantity: m.quantity,
      reason: m.reason,
      referenceType: m.referenceType,
      actorName: m.actor?.person.name ?? "System",
      createdAt: m.createdAt,
    })),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function getScopedAssetHistory(
  database: PrismaClient,
  scope: ActorScope,
  assetId: string,
) {
  const asset = await database.asset.findUnique({
    where: { id: assetId },
    include: {
      item: {
        select: { id: true, name: true, category: { select: { name: true } } },
      },
      location: { select: { id: true, name: true } },
    },
  });
  if (!asset) {
    throw new HttpError(404, "asset_not_found", "Asset not found");
  }

  if (!scope.canViewAllAssets) {
    const allowedAllocation = await database.allocation.findFirst({
      where: {
        assetId,
        ...allocationScopeWhere(scope),
      },
      select: { id: true },
    });
    if (!allowedAllocation) {
      throw new HttpError(403, "forbidden", "You do not have permission");
    }
  }

  const history = await getCoreAssetHistory(database, assetId);
  return {
    asset: {
      id: asset.id,
      tag: asset.tag,
      serial: asset.serial,
      status: asset.status,
      itemName: asset.item.name,
      categoryName: asset.item.category.name,
      locationName: asset.location?.name ?? null,
    },
    ...history,
  };
}
