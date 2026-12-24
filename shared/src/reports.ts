import { z } from "zod";
import { assetStatusSchema } from "./assets.js";

export const reportPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export const dashboardQuerySchema = z.object({
  idleDays: z.coerce.number().int().min(1).max(3650).default(30),
  expiryDays: z.coerce.number().int().min(1).max(365).default(60),
});

export const holdingsQuerySchema = reportPaginationQuerySchema.extend({
  groupBy: z.enum(["all", "person", "department"]).default("all"),
  personId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
});

export const idleAssetsQuerySchema = reportPaginationQuerySchema.extend({
  idleDays: z.coerce.number().int().min(1).max(3650).default(30),
});

export const expiriesQuerySchema = reportPaginationQuerySchema.extend({
  days: z.coerce.number().int().min(1).max(365).default(60),
});

export const stockLedgerReportQuerySchema = reportPaginationQuerySchema.extend({
  itemId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  type: z
    .enum(["OPENING", "RECEIPT", "ISSUE", "RETURN", "ADJUSTMENT", "WRITE_OFF"])
    .optional(),
});

export const assetHistoryReportParamsSchema = z.object({
  assetId: z.string().uuid("Asset ID must be a valid UUID"),
});

export const assetStatusSummarySchema = z.record(
  assetStatusSchema,
  z.number().int().min(0),
);

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;
export type HoldingsQuery = z.infer<typeof holdingsQuerySchema>;
export type IdleAssetsQuery = z.infer<typeof idleAssetsQuerySchema>;
export type ExpiriesQuery = z.infer<typeof expiriesQuerySchema>;
export type StockLedgerReportQuery = z.infer<
  typeof stockLedgerReportQuerySchema
>;
