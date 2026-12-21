import { Router } from "express";
import { assetSchema } from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/middleware.js";
import * as assetService from "./service.js";

export function createAssetRouter(database: PrismaClient) {
  const router = Router();
  const assetRoles = ["SA", "IT", "ST"];

  router.post("/assets", authenticate(database), requireRoles(...assetRoles), requireCsrf, async (req, res) => {
    const input = assetSchema.parse(req.body);
    const asset = await assetService.registerAsset(database, req.user.id, input);
    res.status(201).json({ asset });
  });

  // More routes will follow for status change, etc.

  return router;
}
