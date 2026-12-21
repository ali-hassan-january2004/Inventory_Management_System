import { Router } from "express";
import {
  stockCountIdSchema,
  stockCountSchema,
  stockMovementListQuerySchema,
  stockMovementSchema,
  userListQuerySchema,
} from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  InsufficientStockError,
  InvalidStockMovementError,
  approveStockCount,
  createStockCount,
  listStock,
  listStockCounts,
  listStockMovements,
  recordStockMovement,
  requireStockRefs,
} from "./service.js";

function currentActor(req: { auth?: { userId: string } }) {
  if (!req.auth)
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  return req.auth;
}

export function createStockRouter(database: PrismaClient) {
  const router = Router();
  const authenticated = authenticate(database);
  const stockReadRoles = ["SA", "IT", "ST", "DH", "PR", "FN", "MG", "AU"];
  const stockWriteRoles = ["SA", "IT", "ST"];
  const stockRead = [authenticated, requireRoles(...stockReadRoles)];
  const stockWrite = [authenticated, requireRoles(...stockWriteRoles), requireCsrf];

  router.get("/stock", ...stockRead, async (req, res) => {
    const query = userListQuerySchema.parse(req.query);
    res.json(await listStock(database, query));
  });

  router.get("/stock/movements", ...stockRead, async (req, res) => {
    const query = stockMovementListQuerySchema.parse(req.query);
    res.json(await listStockMovements(database, query));
  });

  router.get("/stock/counts", ...stockRead, async (_req, res) => {
    res.json(await listStockCounts(database));
  });

  router.post("/stock/counts", ...stockWrite, async (req, res) => {
    const actor = currentActor(req);
    const input = stockCountSchema.parse(req.body);
    const count = await createStockCount(database, actor.userId, input);
    res.status(201).json(count);
  });

  router.post("/stock/counts/:id/approve", ...stockWrite, async (req, res) => {
    const actor = currentActor(req);
    const countId = stockCountIdSchema.parse(req.params.id);
    const count = await approveStockCount(database, actor.userId, countId);
    res.json(count);
  });

  router.post("/stock/movements", ...stockWrite, async (req, res) => {
    const actor = currentActor(req);
    const input = stockMovementSchema.parse(req.body);
    await requireStockRefs(database, input);
    try {
      const result = await recordStockMovement(database, {
        ...input,
        actorId: actor.userId,
      });
      res
        .status(201)
        .json({ movement: result.movement, balance: result.balance });
    } catch (error) {
      if (error instanceof InsufficientStockError) {
        throw new HttpError(
          409,
          "insufficient_stock",
          "The movement would make the stock balance negative",
        );
      }
      if (error instanceof InvalidStockMovementError) {
        throw new HttpError(400, "invalid_stock_movement", error.message);
      }
      throw error;
    }
  });

  return router;
}
