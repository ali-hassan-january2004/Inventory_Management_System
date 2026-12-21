import { Router } from "express";
import {
  acknowledgementSchema,
  allocationSchema,
  lossSchema,
  returnSchema,
  transferSchema,
} from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  acknowledgeAllocation,
  createAllocation,
  listAllocations,
  recordAllocationLoss,
  returnAllocation,
  transferAllocation,
} from "./service.js";

function currentActor(req: { auth?: { userId: string } }) {
  const userId = req.auth?.userId;
  if (!userId) {
    throw new HttpError(401, "Authentication required");
  }
  return userId;
}

export function createAllocationRouter(database: PrismaClient) {
  const router = Router();

  router.use(authenticate(database));

  router.post(
    "/allocations",
    requireCsrf,
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER"]),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = allocationSchema.parse(req.body);
        const result = await createAllocation(database, actorId, input);
        res.status(201).json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/acknowledge",
    requireCsrf,
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER"]),
    async (req, res, next) => {
      try {
        acknowledgementSchema.parse(req.body ?? {});
        const actorId = currentActor(req);
        const result = await acknowledgeAllocation(database, actorId, req.params.id);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/return",
    requireCsrf,
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER"]),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = returnSchema.parse(req.body);
        const result = await returnAllocation(database, actorId, req.params.id, input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/transfer",
    requireCsrf,
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER"]),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = transferSchema.parse(req.body);
        const result = await transferAllocation(database, actorId, req.params.id, input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/loss",
    requireCsrf,
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER"]),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = lossSchema.parse(req.body);
        const result = await recordAllocationLoss(database, actorId, req.params.id, input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.get(
    "/allocations",
    requireRoles(database, ["ADMIN", "ASSET_MANAGER", "STORE_KEEPER", "AUDITOR"]),
    async (req, res, next) => {
      try {
        const result = await listAllocations(database, {
          personId: typeof req.query.personId === "string" ? req.query.personId : undefined,
          departmentId:
            typeof req.query.departmentId === "string" ? req.query.departmentId : undefined,
          itemId: typeof req.query.itemId === "string" ? req.query.itemId : undefined,
          assetId: typeof req.query.assetId === "string" ? req.query.assetId : undefined,
          status:
            req.query.status === "active" ||
            req.query.status === "returned" ||
            req.query.status === "all"
              ? req.query.status
              : undefined,
          limit: typeof req.query.limit === "string" ? Number(req.query.limit) : undefined,
          offset: typeof req.query.offset === "string" ? Number(req.query.offset) : undefined,
        });
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  return router;
}
