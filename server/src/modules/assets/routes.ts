import { Router } from "express";
import { assetSchema } from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import * as assetService from "./service.js";

function currentActor(req: { auth?: { userId: string } }) {
  if (!req.auth)
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  return req.auth;
}

export function createAssetRouter(database: PrismaClient) {
  const router = Router();
  const assetRoles = ["SA", "IT", "ST"];

  router.post("/assets", authenticate(database), requireRoles(...assetRoles), requireCsrf, async (req, res) => {
    const actor = currentActor(req);
    const input = assetSchema.parse(req.body);
    const asset = await assetService.registerAsset(database, actor.userId, input);
    res.status(201).json({ asset });
  });

  router.get("/assets/:id/history", authenticate(database), requireRoles(...assetRoles), async (req, res) => {
    const { id } = req.params;
    if (typeof id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    const history = await assetService.getAssetHistory(database, id);
    res.json(history);
  });

  router.get("/assets/:id/qrcode", authenticate(database), requireRoles(...assetRoles), async (req, res) => {
    const { id } = req.params;
    if (typeof id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    const asset = await assetService.getAssetById(database, id);
    const svg = assetService.generateQrCodeSvg(asset.id, asset.tag);
    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  });

  // More routes will follow for status change, etc.

  return router;
}
