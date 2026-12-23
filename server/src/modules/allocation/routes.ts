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
  approveAllocationLoss,
  createAllocation,
  listAllocations,
  recordAllocationLoss,
  returnAllocation,
  transferAllocation,
} from "./service.js";

function currentActor(req: { auth?: { userId: string } }) {
  const userId = req.auth?.userId;
  if (!userId) {
    throw new HttpError(401, "unauthenticated", "Authentication required");
  }
  return userId;
}

function allocationId(req: { params: Record<string, string | string[] | undefined> }): string {
  const id = req.params.id;
  if (typeof id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
  return id;
}

export function createAllocationRouter(database: PrismaClient) {
  const router = Router();

  router.use(authenticate(database));

  router.post(
    "/allocations",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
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
    async (req, res, next) => {
      try {
        const input = acknowledgementSchema.parse(req.body ?? {});
        const actorId = currentActor(req);
        const result = await acknowledgeAllocation(database, actorId, allocationId(req), input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/return",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = returnSchema.parse(req.body);
        const result = await returnAllocation(database, actorId, allocationId(req), input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/transfer",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = transferSchema.parse(req.body);
        const result = await transferAllocation(database, actorId, allocationId(req), input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post(
    "/allocations/:id/loss",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
    async (req, res, next) => {
      try {
        const actorId = currentActor(req);
        const input = lossSchema.parse(req.body);
        const result = await recordAllocationLoss(database, actorId, allocationId(req), input);
        res.json(result);
      } catch (error) {
        next(error);
      }
    }
  );

  router.post("/allocations/:id/loss/approve", requireCsrf, async (req, res, next) => {
    try {
      const actorId = currentActor(req);
      const roles = req.auth?.roles ?? [];
      const approval = roles.includes("DH") ? "DH" : roles.some((role) => role === "IT" || role === "ST") ? "OPS" : undefined;
      if (!approval) throw new HttpError(403, "forbidden", "Department Head and IT or Store approval are required");
      res.json(await approveAllocationLoss(database, actorId, allocationId(req), approval));
    } catch (error) { next(error); }
  });

  router.get(
    "/allocations",
    requireRoles("SA", "IT", "ST", "AU"),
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

  router.get("/my-items", async (req, res, next) => {
    try {
      const user = await database.user.findUnique({ where: { id: currentActor(req) }, select: { personId: true } });
      if (!user) throw new HttpError(404, "person_not_found", "Linked person record not found");
      res.json(await listAllocations(database, { personId: user.personId, status: "all", limit: 100 }));
    } catch (error) { next(error); }
  });

  return router;
}
