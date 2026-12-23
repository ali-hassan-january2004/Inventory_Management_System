import { z } from "zod";

export const assetStatusSchema = z.enum([
  "IN_STOCK",
  "ASSIGNED",
  "UNDER_REPAIR",
  "LOST",
  "RETIRED",
  "DISPOSED",
]);

export type AssetStatus = z.infer<typeof assetStatusSchema>;

export const assetSchema = z.object({
  itemId: z.string().uuid(),
  tag: z.string().regex(/^[A-Z]{3}-\d{5}$/, "Tag must match CAT-00001 format"),
  serial: z.string().max(160).optional().nullable(),
  cost: z.number().min(0).optional().nullable(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format must be YYYY-MM-DD").optional().nullable(),
  warrantyEnd: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format must be YYYY-MM-DD").optional().nullable(),
  locationId: z.string().uuid().optional().nullable(),
  condition: z.string().max(80).optional().nullable(),
});

export type AssetInput = z.infer<typeof assetSchema>;

export const assetListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().optional(),
  status: assetStatusSchema.optional(),
  itemId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
});

export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

export const assetStatusTransitionSchema = z.object({
  status: assetStatusSchema,
  condition: z.string().max(80).optional().nullable(),
  reason: z.string().optional(),
});

export type AssetStatusTransition = z.infer<typeof assetStatusTransitionSchema>;

export const assetComponentSchema = z.object({
  action: z.enum(["INSTALL", "REMOVE"]),
  name: z.string().trim().min(1).max(160),
  serial: z.string().trim().max(160).optional(),
  notes: z.string().trim().max(500).optional(),
});
export type AssetComponentInput = z.infer<typeof assetComponentSchema>;

export const assetUpdateSchema = assetSchema.partial();
export type AssetUpdate = z.infer<typeof assetUpdateSchema>;
