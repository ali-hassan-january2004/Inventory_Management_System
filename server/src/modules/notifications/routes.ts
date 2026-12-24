import { notificationListQuerySchema } from "@ims/shared";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf } from "../auth/session.js";
import {
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from "./service.js";

function currentUserId(req: { auth?: { userId: string } }) {
  if (!req.auth) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  return req.auth.userId;
}

export function createNotificationsRouter(database: PrismaClient) {
  const router = Router();
  router.use(authenticate(database));

  router.get("/", async (req, res) => {
    const query = notificationListQuerySchema.parse(req.query);
    res.json(await listNotifications(database, currentUserId(req), query));
  });

  router.post("/read-all", requireCsrf, async (req, res) => {
    res.json(await markAllNotificationsRead(database, currentUserId(req)));
  });

  router.post("/:id/read", requireCsrf, async (req, res) => {
    if (typeof req.params.id !== "string") {
      throw new HttpError(400, "invalid_id", "Notification ID is required");
    }
    res.json({
      notification: await markNotificationRead(
        database,
        currentUserId(req),
        req.params.id,
      ),
    });
  });

  return router;
}
