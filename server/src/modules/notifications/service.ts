import type { NotificationListQuery } from "@ims/shared";
import type {
  NotificationType,
  Prisma,
  PrismaClient,
} from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";

type DbOrTx = PrismaClient | Prisma.TransactionClient;

export type CreateNotificationInput = {
  userIds: string[];
  type: NotificationType;
  title: string;
  message: string;
  entity?: string;
  entityId?: string;
};

export async function notifyUsers(db: DbOrTx, input: CreateNotificationInput) {
  const uniqueIds = [...new Set(input.userIds.filter(Boolean))];
  if (uniqueIds.length === 0) return 0;

  const result = await db.notification.createMany({
    data: uniqueIds.map((userId) => ({
      userId,
      type: input.type,
      title: input.title.slice(0, 160),
      message: input.message.slice(0, 500),
      entity: input.entity ?? null,
      entityId: input.entityId ?? null,
    })),
  });
  return result.count;
}

export async function notifyRoleCodes(
  db: DbOrTx,
  roleCodes: string[],
  payload: Omit<CreateNotificationInput, "userIds"> & {
    departmentId?: string | null;
    excludeUserId?: string;
  },
) {
  const uniqueCodes = [...new Set(roleCodes.filter(Boolean))];
  if (uniqueCodes.length === 0) return 0;

  const users = await db.user.findMany({
    where: {
      status: "ACTIVE",
      roles: { some: { role: { code: { in: uniqueCodes } } } },
      ...(payload.excludeUserId ? { id: { not: payload.excludeUserId } } : {}),
      ...(payload.departmentId
        ? {
            person: {
              OR: [
                { departmentId: payload.departmentId },
                { headedDepartments: { some: { id: payload.departmentId } } },
              ],
            },
          }
        : {}),
    },
    select: { id: true },
  });

  return notifyUsers(db, {
    userIds: users.map((u) => u.id),
    type: payload.type,
    title: payload.title,
    message: payload.message,
    entity: payload.entity,
    entityId: payload.entityId,
  });
}

export async function listNotifications(
  database: PrismaClient,
  userId: string,
  query: NotificationListQuery,
) {
  const where: Prisma.NotificationWhereInput = {
    userId,
    ...(query.unreadOnly ? { readAt: null } : {}),
  };

  const [items, total, unreadCount] = await Promise.all([
    database.notification.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.notification.count({ where }),
    database.notification.count({ where: { userId, readAt: null } }),
  ]);

  return {
    items,
    page: query.page,
    limit: query.limit,
    total,
    unreadCount,
  };
}

export async function markNotificationRead(
  database: PrismaClient,
  userId: string,
  id: string,
) {
  const existing = await database.notification.findFirst({
    where: { id, userId },
  });
  if (!existing) {
    throw new HttpError(
      404,
      "notification_not_found",
      "Notification not found",
    );
  }
  if (existing.readAt) return existing;

  return database.notification.update({
    where: { id },
    data: { readAt: new Date() },
  });
}

export async function markAllNotificationsRead(
  database: PrismaClient,
  userId: string,
) {
  const result = await database.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return { updatedCount: result.count };
}
