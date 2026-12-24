import { z } from "zod";

export const requestTypeSchema = z.enum([
  "ITEM",
  "PURCHASE",
  "LOSS",
  "DISPOSAL",
]);

export const requestStatusSchema = z.enum([
  "SUBMITTED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
  "AWAITING_PURCHASE",
  "FULFILLED",
]);

export const createRequestLineSchema = z.object({
  itemId: z.string().uuid(),
  quantity: z.number().int().positive().max(2_147_483_647),
  estimatedCost: z.number().min(0).optional().nullable(),
});

export const createRequestSchema = z.object({
  type: z.enum(["ITEM", "PURCHASE"]).default("ITEM"),
  reason: z.string().trim().min(1, "Reason is required").max(1000),
  lines: z.array(createRequestLineSchema).min(1).max(30),
});

export const requestListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: requestStatusSchema.optional(),
  type: requestTypeSchema.optional(),
  view: z.enum(["mine", "approvals", "fulfilment", "all"]).default("mine"),
});

export const requestDecisionSchema = z.object({
  comment: z.string().trim().max(500).optional(),
});

export const requestRejectSchema = z.object({
  comment: z.string().trim().min(1, "Rejection reason is required").max(500),
});

export const requestReassignSchema = z.object({
  approverUserId: z.string().uuid().optional(),
  approverRole: z.enum(["DH", "FN", "MG"]).optional(),
  comment: z.string().trim().min(1, "Reason is required").max(500),
});

export const requestFulfilLineSchema = z.object({
  lineId: z.string().uuid(),
  assetIds: z.array(z.string().uuid()).optional(),
  locationId: z.string().uuid().optional(),
  quantity: z.number().int().positive().optional(),
});

export const requestFulfilSchema = z.object({
  lines: z.array(requestFulfilLineSchema).optional(),
  dueAt: z.string().datetime().optional().nullable(),
  markAwaitingPurchase: z.boolean().optional(),
  reason: z.string().trim().max(500).optional(),
});

export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
});

export type CreateRequestInput = z.infer<typeof createRequestSchema>;
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;
export type RequestFulfilInput = z.infer<typeof requestFulfilSchema>;
export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
