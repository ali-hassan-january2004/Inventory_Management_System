import { userListQuerySchema } from "@ims/shared";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { authenticate, requireRoles } from "../auth/session.js";

export function createAuditRouter(database: PrismaClient) {
  const router = Router();

  router.get(
    "/",
    authenticate(database),
    requireRoles("SA", "AU"),
    async (req, res) => {
      const query = userListQuerySchema.parse(req.query);
      const search = query.search;
      const where = search
        ? {
            OR: [
              { action: { contains: search, mode: "insensitive" as const } },
              { entity: { contains: search, mode: "insensitive" as const } },
              {
                actor: {
                  is: {
                    email: { contains: search, mode: "insensitive" as const },
                  },
                },
              },
            ],
          }
        : {};
      const [items, total] = await Promise.all([
        database.auditLog.findMany({
          where,
          include: {
            actor: { include: { person: { select: { name: true } } } },
          },
          orderBy: { at: "desc" },
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        database.auditLog.count({ where }),
      ]);

      res.json({
        items: items.map((item) => ({
          id: item.id,
          actor: item.actor
            ? { email: item.actor.email, name: item.actor.person.name }
            : null,
          action: item.action,
          entity: item.entity,
          entityId: item.entityId,
          before: item.before,
          after: item.after,
          at: item.at,
        })),
        page: query.page,
        limit: query.limit,
        total,
      });
    },
  );

  return router;
}
