import { z } from "zod";

export const allocationSchema = z.object({
  assetId: z.string().uuid().nullable().optional(),
  itemId: z.string().uuid().nullable().optional(),
  quantity: z.number().int().min(1).default(1),
  personId: z.string().uuid().nullable().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  dueAt: z.string().datetime().nullable().optional(),
});

export type AllocationInput = z.infer<typeof allocationSchema>;

export const acknowledgementSchema = z.object({
  signature: z.string().trim().max(500).optional(),
});

export type AcknowledgementInput = z.infer<typeof acknowledgementSchema>;

export const returnSchema = z.object({
  returnedQuantity: z.number().int().min(1),
  condition: z.string().trim().max(80),
  newAssetStatus: z.enum(["IN_STOCK", "UNDER_REPAIR", "RETIRED"]).optional(),
});

export type ReturnInput = z.infer<typeof returnSchema>;

export const transferSchema = z.object({
  toPersonId: z.string().uuid().nullable().optional(),
  toDepartmentId: z.string().uuid().nullable().optional(),
});

export type TransferInput = z.infer<typeof transferSchema>;

export const lossSchema = z.object({
  notes: z.string().trim().min(1).max(500),
});

export type LossInput = z.infer<typeof lossSchema>;
