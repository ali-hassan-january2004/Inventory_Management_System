import { z } from "zod";

export const importTypeSchema = z.enum([
  "people",
  "items",
  "assets",
  "opening_stock",
]);

export type ImportType = z.infer<typeof importTypeSchema>;

export const importRowErrorSchema = z.object({
  row: z.number().int().min(1),
  errors: z.array(z.string()).min(1),
});

export type ImportRowError = z.infer<typeof importRowErrorSchema>;

export const importResultSchema = z.object({
  type: importTypeSchema,
  importedCount: z.number().int().min(0),
});

export type ImportResult = z.infer<typeof importResultSchema>;

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const importPersonRowSchema = z
  .object({
    employeeCode: z.string().trim().min(1, "Employee code is required").max(64),
    name: z.string().trim().min(1, "Name is required").max(200),
    department: z.string().trim().max(120).optional(),
    designation: z.string().trim().max(120).optional(),
    type: z
      .enum(["EMPLOYEE", "INTERN", "CONTRACTOR", "SUPPORT"])
      .default("EMPLOYEE"),
    status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
    joinDate: dateOnlySchema.optional(),
    endDate: dateOnlySchema.optional(),
  })
  .refine(
    (row) => !row.joinDate || !row.endDate || row.endDate >= row.joinDate,
    { message: "End date cannot be earlier than join date" },
  );

export const importItemRowSchema = z.object({
  categoryCode: z.string().trim().min(1, "Category code is required").max(64),
  name: z.string().trim().min(1, "Item name is required").max(180),
  brand: z.string().trim().max(120).optional(),
  model: z.string().trim().max(120).optional(),
  unit: z.string().trim().min(1).max(40).default("each"),
  reorderLevel: z
    .number()
    .int("Reorder level must be a whole number")
    .min(0, "Reorder level cannot be negative")
    .max(2_147_483_647)
    .default(0),
});

export const importAssetRowSchema = z.object({
  tag: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}-\d{5}$/, "Tag must match CAT-00001 format"),
  itemName: z.string().trim().min(1, "Item name is required").max(180),
  serial: z.string().trim().max(160).optional(),
  locationName: z.string().trim().max(160).optional(),
  cost: z.number().min(0, "Cost cannot be negative").optional(),
  purchaseDate: dateOnlySchema.optional(),
  warrantyEnd: dateOnlySchema.optional(),
  condition: z.string().trim().max(80).optional(),
});

export const importOpeningStockRowSchema = z.object({
  itemName: z.string().trim().min(1, "Item name is required").max(180),
  locationName: z.string().trim().min(1, "Location is required").max(160),
  quantity: z
    .number()
    .int("Quantity must be a whole number")
    .positive("Quantity must be greater than zero")
    .max(2_147_483_647),
  reason: z.string().trim().max(500).optional(),
});
