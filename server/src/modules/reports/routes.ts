import {
  assetHistoryReportParamsSchema,
  dashboardQuerySchema,
  expiriesQuerySchema,
  holdingsQuerySchema,
  idleAssetsQuerySchema,
  reportPaginationQuerySchema,
  stockLedgerReportQuerySchema,
} from "@ims/shared";
import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireRoles } from "../auth/session.js";
import {
  generateHoldingsExcel,
  getAssetExpiries,
  getDashboardSummary,
  getHoldings,
  getIdleAssets,
  getLowStock,
  getPendingApprovals,
  getScopedAssetHistory,
  getStockLedger,
  resolveActorScope,
} from "./service.js";

function currentActor(req: { auth?: { userId: string; roles: string[] } }) {
  if (!req.auth) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  return req.auth;
}

export function createReportsRouter(database: PrismaClient) {
  const router = Router();
  const stockViewRoles = ["SA", "IT", "ST", "DH", "PR", "FN", "MG", "AU"];
  const idleRoles = ["SA", "IT", "ST", "FN", "MG", "AU"];
  const pendingApprovalRoles = ["SA", "IT", "ST", "DH", "MG", "AU"];

  router.get("/dashboard", authenticate(database), async (req, res) => {
    const query = dashboardQuerySchema.parse(req.query);
    const scope = await resolveActorScope(database, currentActor(req));
    res.json(await getDashboardSummary(database, scope, query));
  });

  router.get("/holdings", authenticate(database), async (req, res) => {
    const query = holdingsQuerySchema.parse(req.query);
    const scope = await resolveActorScope(database, currentActor(req));
    res.json(await getHoldings(database, scope, query));
  });

  router.get("/holdings/export", authenticate(database), async (req, res) => {
    const query = holdingsQuerySchema.parse(req.query);
    const scope = await resolveActorScope(database, currentActor(req));
    const buffer = await generateHoldingsExcel(database, scope, query);
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader(
      "Content-Disposition",
      'attachment; filename="asset_holdings.xlsx"',
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  });

  router.get(
    "/idle-assets",
    authenticate(database),
    requireRoles(...idleRoles),
    async (req, res) => {
      const query = idleAssetsQuerySchema.parse(req.query);
      res.json(await getIdleAssets(database, query));
    },
  );

  router.get(
    "/low-stock",
    authenticate(database),
    requireRoles(...stockViewRoles),
    async (req, res) => {
      const query = reportPaginationQuerySchema.parse(req.query);
      res.json(await getLowStock(database, query));
    },
  );

  router.get(
    "/pending-approvals",
    authenticate(database),
    requireRoles(...pendingApprovalRoles),
    async (req, res) => {
      const query = reportPaginationQuerySchema.parse(req.query);
      const scope = await resolveActorScope(database, currentActor(req));
      res.json(await getPendingApprovals(database, scope, query));
    },
  );

  router.get("/expiries", authenticate(database), async (req, res) => {
    const query = expiriesQuerySchema.parse(req.query);
    const scope = await resolveActorScope(database, currentActor(req));
    res.json(await getAssetExpiries(database, scope, query));
  });

  router.get(
    "/stock-ledger",
    authenticate(database),
    requireRoles(...stockViewRoles),
    async (req, res) => {
      const query = stockLedgerReportQuerySchema.parse(req.query);
      res.json(await getStockLedger(database, query));
    },
  );

  router.get(
    "/asset-history/:assetId",
    authenticate(database),
    async (req, res) => {
      const params = assetHistoryReportParamsSchema.parse(req.params);
      const scope = await resolveActorScope(database, currentActor(req));
      res.json(await getScopedAssetHistory(database, scope, params.assetId));
    },
  );

  return router;
}
