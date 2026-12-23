import { Router } from "express";
import { assetComponentSchema, assetListQuerySchema, assetSchema, assetStatusTransitionSchema, assetUpdateSchema } from "@ims/shared";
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

  router.get("/assets", authenticate(database), requireRoles(...assetRoles), async (req, res) => {
    const query = assetListQuerySchema.parse(req.query);
    res.json(await assetService.listAssets(database, query));
  });

  router.get("/assets/:id", authenticate(database), async (req, res) => {
    if (typeof req.params.id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    res.json({ asset: await assetService.getAssetById(database, req.params.id) });
  });

  router.patch("/assets/:id", authenticate(database), requireRoles(...assetRoles), requireCsrf, async (req, res) => {
    const actor = currentActor(req);
    if (typeof req.params.id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    const input = assetUpdateSchema.parse(req.body);
    res.json({ asset: await assetService.updateAsset(database, actor.userId, req.params.id, input) });
  });

  router.patch("/assets/:id/status", authenticate(database), requireRoles(...assetRoles), requireCsrf, async (req, res) => {
    const actor = currentActor(req);
    if (typeof req.params.id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    const input = assetStatusTransitionSchema.parse(req.body);
    res.json({ asset: await assetService.changeAssetStatus(database, actor.userId, req.params.id, input) });
  });

  router.post("/assets/:id/wipe", authenticate(database), requireRoles(...assetRoles), requireCsrf, async (req, res) => {
    const actor = currentActor(req);
    if (typeof req.params.id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    res.json({ asset: await assetService.recordAssetWipe(database, actor.userId, req.params.id) });
  });

  router.post("/assets/:id/components", authenticate(database), requireRoles("SA", "IT"), requireCsrf, async (req, res) => {
    const actor = currentActor(req);
    if (typeof req.params.id !== "string") throw new HttpError(400, "invalid_id", "ID must be a string");
    const input = assetComponentSchema.parse(req.body);
    res.status(201).json({ asset: await assetService.recordAssetComponent(database, actor.userId, req.params.id, input) });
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
    const svg = await assetService.generateQrCodeSvg(asset.id, asset.tag);
    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  });

  return router;
}
