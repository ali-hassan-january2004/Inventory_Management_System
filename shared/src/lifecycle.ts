import { z } from "zod";

export const designationKitLineSchema = z.object({
  itemId: z.string().uuid(),
  quantity: z.number().int().positive().max(2_147_483_647).default(1),
});

export const designationKitSchema = z.object({
  designation: z.string().trim().min(1, "Designation is required").max(120),
  description: z.string().trim().max(500).optional().nullable(),
  isActive: z.boolean().default(true),
  lines: z.array(designationKitLineSchema).min(1).max(30),
});

export const designationKitUpdateSchema = designationKitSchema
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });

export const onboardPersonSchema = z.object({
  kitId: z.string().uuid().optional(),
  notes: z.string().trim().max(500).optional(),
});

const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD format");

export const startExitSchema = z.object({
  exitDate: dateOnlySchema,
  notes: z.string().trim().max(1000).optional(),
});

export const completeClearanceSchema = z.object({
  notes: z.string().trim().max(1000).optional(),
});

export type DesignationKitInput = z.infer<typeof designationKitSchema>;
export type DesignationKitUpdateInput = z.infer<
  typeof designationKitUpdateSchema
>;
export type OnboardPersonInput = z.infer<typeof onboardPersonSchema>;
export type StartExitInput = z.infer<typeof startExitSchema>;
