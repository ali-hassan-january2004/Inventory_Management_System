import {
  createRequestSchema,
  requestDecisionSchema,
  requestFulfilSchema,
  requestListQuerySchema,
  requestReassignSchema,
  requestRejectSchema,
} from "@ims/shared";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  approveRequest,
  cancelRequest,
  convertToPurchaseRequest,
  createRequest,
  fulfilRequest,
  getRequestById,
  listRequests,
  reassignRequestApprover,
  rejectRequest,
} from "./service.js";

function actorOf(req: { auth?: { userId: string; roles: string[] } }) {
  if (!req.auth) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  return req.auth;
}

function idOf(raw: string | string[] | undefined): string {
  if (typeof raw !== "string") {
    throw new HttpError(400, "invalid_id", "Request ID is required");
  }
  return raw;
}

export function createRequestsRouter(database: PrismaClient) {
  const router = Router();
  router.use(authenticate(database));

  router.get("/", async (req, res) => {
    const query = requestListQuerySchema.parse(req.query);
    res.json(await listRequests(database, actorOf(req), query));
  });

  router.post("/", requireCsrf, async (req, res) => {
    const input = createRequestSchema.parse(req.body);
    const created = await createRequest(database, actorOf(req), input);
    res.status(201).json({ request: created });
  });

  router.get("/:id", async (req, res) => {
    res.json({
      request: await getRequestById(
        database,
        actorOf(req),
        idOf(req.params.id),
      ),
    });
  });

  router.post("/:id/approve", requireCsrf, async (req, res) => {
    const input = requestDecisionSchema.parse(req.body ?? {});
    res.json({
      request: await approveRequest(
        database,
        actorOf(req),
        idOf(req.params.id),
        input.comment,
      ),
    });
  });

  router.post("/:id/reject", requireCsrf, async (req, res) => {
    const input = requestRejectSchema.parse(req.body);
    res.json({
      request: await rejectRequest(
        database,
        actorOf(req),
        idOf(req.params.id),
        input.comment,
      ),
    });
  });

  router.post("/:id/cancel", requireCsrf, async (req, res) => {
    const input = requestDecisionSchema.parse(req.body ?? {});
    res.json({
      request: await cancelRequest(
        database,
        actorOf(req),
        idOf(req.params.id),
        input.comment,
      ),
    });
  });

  router.post(
    "/:id/reassign",
    requireCsrf,
    requireRoles("SA"),
    async (req, res) => {
      const input = requestReassignSchema.parse(req.body);
      res.json({
        request: await reassignRequestApprover(
          database,
          actorOf(req),
          idOf(req.params.id),
          input,
        ),
      });
    },
  );

  router.post(
    "/:id/convert-to-purchase",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
    async (req, res) => {
      const input = requestDecisionSchema.parse(req.body ?? {});
      res.status(201).json({
        purchaseRequest: await convertToPurchaseRequest(
          database,
          actorOf(req),
          idOf(req.params.id),
          input.comment,
        ),
      });
    },
  );

  router.post(
    "/:id/fulfil",
    requireCsrf,
    requireRoles("SA", "IT", "ST"),
    async (req, res) => {
      const input = requestFulfilSchema.parse(req.body ?? {});
      res.json({
        request: await fulfilRequest(
          database,
          actorOf(req),
          idOf(req.params.id),
          input,
        ),
      });
    },
  );

  return router;
}
