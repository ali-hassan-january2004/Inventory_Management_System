import {
  createUserSchema,
  updateUserSchema,
  userListQuerySchema,
} from "@ims/shared";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  createUser,
  getRoleOptions,
  listUsers,
  resetUserPassword,
  updateUser,
} from "./service.js";

export function createUsersRouter(database: PrismaClient) {
  const router = Router();
  const superAdmin = [authenticate(database), requireRoles("SA")];

  router.get("/roles", ...superAdmin, (_req, res) => {
    res.json({ items: getRoleOptions() });
  });

  router.get("/", ...superAdmin, async (req, res) => {
    const query = userListQuerySchema.parse(req.query);
    res.json(await listUsers(database, query));
  });

  router.post("/", ...superAdmin, requireCsrf, async (req, res) => {
    if (!req.auth)
      throw new HttpError(401, "unauthenticated", "Sign in to continue");
    const input = createUserSchema.parse(req.body);
    res.status(201).json({
      user: await createUser(database, req.auth.userId, input),
    });
  });

  router.patch("/:id", ...superAdmin, requireCsrf, async (req, res) => {
    if (!req.auth)
      throw new HttpError(401, "unauthenticated", "Sign in to continue");
    const id = req.params.id;
    if (typeof id !== "string") {
      throw new HttpError(400, "id_required", "User id is required");
    }
    res.json({
      user: await updateUser(
        database,
        req.auth.userId,
        id,
        updateUserSchema.parse(req.body),
      ),
    });
  });

  router.post(
    "/:id/reset-password",
    ...superAdmin,
    requireCsrf,
    async (req, res) => {
      if (!req.auth)
        throw new HttpError(401, "unauthenticated", "Sign in to continue");
      const id = req.params.id;
      if (typeof id !== "string") {
        throw new HttpError(400, "id_required", "User id is required");
      }
      res.json({
        ...(await resetUserPassword(database, req.auth.userId, id)),
      });
    },
  );

  return router;
}
