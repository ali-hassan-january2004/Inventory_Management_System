import {
  completeClearanceSchema,
  designationKitSchema,
  designationKitUpdateSchema,
  onboardPersonSchema,
  startExitSchema,
} from "@ims/shared";
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { env } from "../../config/env.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  completeClearance,
  createKit,
  disableDueExitLogins,
  generateClearancePdf,
  getClearance,
  listKits,
  onboardPerson,
  startExit,
  updateKit,
} from "./service.js";

function actorIdOf(req: { auth?: { userId: string } }): string {
  if (!req.auth) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  return req.auth.userId;
}

function idOf(raw: string | string[] | undefined): string {
  if (typeof raw !== "string") {
    throw new HttpError(400, "invalid_id", "ID is required");
  }
  return raw;
}

function verifyJobSecret(supplied?: string): boolean {
  const expected = env.JOB_SECRET;
  if (!expected || !supplied) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(supplied);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createLifecycleRouter(database: PrismaClient) {
  const router = Router();

  // Scheduled daily job endpoint (EMP-05 login disable on exit date)
  router.post("/jobs/daily", async (req, res) => {
    if (!verifyJobSecret(req.get("x-job-secret"))) {
      throw new HttpError(401, "unauthorized", "Invalid job secret");
    }
    res.json(await disableDueExitLogins(database));
  });

  // Designation kits (EMP-01)
  router.get(
    "/kits",
    authenticate(database),
    requireRoles("SA", "HR", "IT", "ST", "AU"),
    async (_req, res) => {
      res.json({ items: await listKits(database) });
    },
  );

  router.post(
    "/kits",
    authenticate(database),
    requireRoles("SA", "HR"),
    requireCsrf,
    async (req, res) => {
      const input = designationKitSchema.parse(req.body);
      res.status(201).json({
        kit: await createKit(database, actorIdOf(req), input),
      });
    },
  );

  router.patch(
    "/kits/:id",
    authenticate(database),
    requireRoles("SA", "HR"),
    requireCsrf,
    async (req, res) => {
      const input = designationKitUpdateSchema.parse(req.body);
      res.json({
        kit: await updateKit(
          database,
          actorIdOf(req),
          idOf(req.params.id),
          input,
        ),
      });
    },
  );

  // Onboarding (EMP-02)
  router.post(
    "/people/:id/onboard",
    authenticate(database),
    requireRoles("SA", "HR"),
    requireCsrf,
    async (req, res) => {
      const input = onboardPersonSchema.parse(req.body ?? {});
      res
        .status(201)
        .json(
          await onboardPerson(
            database,
            actorIdOf(req),
            idOf(req.params.id),
            input,
          ),
        );
    },
  );

  // Exit & clearance (EMP-03, EMP-04, EMP-05)
  router.post(
    "/people/:id/exit",
    authenticate(database),
    requireRoles("SA", "HR"),
    requireCsrf,
    async (req, res) => {
      const input = startExitSchema.parse(req.body);
      res.status(201).json({
        clearance: await startExit(
          database,
          actorIdOf(req),
          idOf(req.params.id),
          input,
        ),
      });
    },
  );

  router.get(
    "/people/:id/clearance",
    authenticate(database),
    requireRoles("SA", "HR", "IT", "ST", "DH", "MG", "AU"),
    async (req, res) => {
      res.json(await getClearance(database, idOf(req.params.id)));
    },
  );

  router.post(
    "/people/:id/clearance/complete",
    authenticate(database),
    requireRoles("SA", "HR"),
    requireCsrf,
    async (req, res) => {
      const input = completeClearanceSchema.parse(req.body ?? {});
      res.json({
        clearance: await completeClearance(
          database,
          actorIdOf(req),
          idOf(req.params.id),
          input.notes,
        ),
      });
    },
  );

  router.get(
    "/people/:id/clearance/pdf",
    authenticate(database),
    requireRoles("SA", "HR", "IT", "ST", "DH", "MG", "AU"),
    async (req, res) => {
      const { fileName, buffer } = await generateClearancePdf(
        database,
        idOf(req.params.id),
      );
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${fileName}"`,
      );
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.send(buffer);
    },
  );

  return router;
}
