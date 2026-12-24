import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import type { PrismaClient } from "./generated/prisma/client.js";
import { env } from "./config/env.js";
import { createPrismaClient } from "./lib/prisma.js";
import { errorHandler, notFoundHandler } from "./middleware/errorHandler.js";
import { createAuditRouter } from "./modules/audit/routes.js";
import { createAuthRouter } from "./modules/auth/routes.js";
import { healthRouter } from "./modules/health/routes.js";
import { createUsersRouter } from "./modules/users/routes.js";
import { createMasterDataRouter } from "./modules/master-data/routes.js";
import { createStockRouter } from "./modules/stock/routes.js";
import { createAssetRouter } from "./modules/assets/routes.js";
import { createAllocationRouter } from "./modules/allocation/routes.js";
import { createImportRouter } from "./modules/import/routes.js";
import { createReportsRouter } from "./modules/reports/routes.js";
import { createRequestsRouter } from "./modules/requests/routes.js";
import { createNotificationsRouter } from "./modules/notifications/routes.js";
import { createLifecycleRouter } from "./modules/lifecycle/routes.js";
import { createMaintenanceRouter } from "./modules/maintenance/routes.js";
import {
  cloudinaryImageStorage,
  type ImageStorage,
} from "./modules/master-data/imageStorage.js";

function clientDistPath(): string {
  const serverDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "..",
  );
  return path.resolve(serverDir, "../client/dist");
}

export function createApp(
  database: PrismaClient = createPrismaClient(
    env.DATABASE_URL ?? "postgresql://ims:ims@localhost:5432/ims?schema=public",
  ),
  imageStorage: ImageStorage = cloudinaryImageStorage,
) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.NODE_ENV === "production" ? 1 : false);
  app.use(express.json({ limit: "32kb" }));
  app.use("/api/v1", healthRouter);
  app.use("/api/v1/auth", createAuthRouter(database));
  app.use("/api/v1/users", createUsersRouter(database));
  app.use("/api/v1/audit", createAuditRouter(database));
  app.use("/api/v1", createMasterDataRouter(database, imageStorage));
  app.use("/api/v1", createStockRouter(database));
  app.use("/api/v1", createAssetRouter(database));
  app.use("/api/v1", createAllocationRouter(database));
  app.use("/api/v1", createImportRouter(database));
  app.use("/api/v1/reports", createReportsRouter(database));
  app.use("/api/v1/requests", createRequestsRouter(database));
  app.use("/api/v1/notifications", createNotificationsRouter(database));
  app.use("/api/v1/maintenance", createMaintenanceRouter(database));
  app.use("/api/v1", createLifecycleRouter(database));

  const clientDist = clientDistPath();
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.use((req, res, next) => {
      if (req.method !== "GET" || req.path.startsWith("/api/")) {
        next();
        return;
      }
      res.sendFile(path.join(clientDist, "index.html"));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
