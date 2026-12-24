import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.literal("ok"),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const roleOptions = [
  { code: "SA", name: "Super Admin" },
  { code: "IT", name: "IT Admin" },
  { code: "ST", name: "Store Officer" },
  { code: "HR", name: "HR" },
  { code: "DH", name: "Department Head" },
  { code: "PR", name: "Procurement" },
  { code: "FN", name: "Finance" },
  { code: "MG", name: "Management" },
  { code: "EM", name: "Employee" },
  { code: "AU", name: "Auditor" },
] as const;

export const roleCodeSchema = z.enum([
  "SA",
  "IT",
  "ST",
  "HR",
  "DH",
  "PR",
  "FN",
  "MG",
  "EM",
  "AU",
]);

export type RoleCode = z.infer<typeof roleCodeSchema>;

export const passwordSchema = z.string().min(10).max(200);

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  password: z.string().min(1).max(200),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(200),
  newPassword: passwordSchema,
});

export const createUserSchema = z.object({
  employeeCode: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  designation: z.string().trim().max(120).optional(),
  departmentId: z.string().uuid().nullable().optional(),
  email: z.string().trim().toLowerCase().email().max(320),
  temporaryPassword: passwordSchema,
  roles: z.array(roleCodeSchema).min(1).max(10),
});

export const updateUserSchema = z
  .object({
    status: z.enum(["ACTIVE", "DISABLED"]).optional(),
    roles: z.array(roleCodeSchema).min(1).max(10).optional(),
  })
  .refine((value) => value.status !== undefined || value.roles !== undefined, {
    message: "Provide a status or role change",
  });

export const userListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

const optionalUuidSchema = z.string().uuid().nullable().optional();
const dateOnlySchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Enter a valid date")
  .nullable()
  .optional();

export const departmentSchema = z.object({
  name: z.string().trim().min(1).max(120),
  headPersonId: optionalUuidSchema,
});

export const personSchema = z.object({
  employeeCode: z.string().trim().min(1).max(64),
  name: z.string().trim().min(1).max(200),
  departmentId: optionalUuidSchema,
  designation: z.string().trim().max(120).nullable().optional(),
  type: z
    .enum(["EMPLOYEE", "INTERN", "CONTRACTOR", "SUPPORT"])
    .default("EMPLOYEE"),
  status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE"),
  joinDate: dateOnlySchema,
  endDate: dateOnlySchema,
});

export const locationSchema = z.object({
  name: z.string().trim().min(1).max(160),
  type: z.enum(["FLOOR", "ROOM", "STORE"]),
  parentId: optionalUuidSchema,
  departmentId: optionalUuidSchema,
});

export const customFieldSchema = z.object({
  key: z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(80),
  type: z.enum(["TEXT", "NUMBER", "DATE", "BOOLEAN"]),
  required: z.boolean().default(false),
});

const customFieldsSchema = z
  .array(customFieldSchema)
  .max(30)
  .refine(
    (fields) =>
      new Set(fields.map((field) => field.key)).size === fields.length,
    "Custom field keys must be unique",
  );

export const categorySchema = z.object({
  name: z.string().trim().min(1).max(120),
  code: z.string().trim().min(1).max(64),
  trackingType: z.enum(["ASSET", "QUANTITY"]),
  returnable: z.boolean().default(false),
  hasStorage: z.boolean().default(false),
  ownerRoleCode: z.enum(["IT", "ST"]),
  depreciationYears: z.number().int().positive().max(100).nullable().optional(),
  customFields: customFieldsSchema.default([]),
});

export const categoryUpdateSchema = categorySchema
  .partial()
  .extend({
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });

export const itemSchema = z.object({
  categoryId: z.string().uuid(),
  name: z.string().trim().min(1).max(180),
  brand: z.string().trim().max(120).nullable().optional(),
  model: z.string().trim().max(120).nullable().optional(),
  unit: z.string().trim().min(1).max(40).default("each"),
  reorderLevel: z.number().int().min(0).max(2_147_483_647).default(0),
});

export const itemUpdateSchema = itemSchema
  .partial()
  .extend({
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: "Provide at least one field to update",
  });

export const masterDataListQuerySchema = userListQuerySchema.extend({
  status: z.enum(["ACTIVE", "INACTIVE"]).optional(),
  active: z
    .enum(["true", "false"])
    .transform((value) => value === "true")
    .optional(),
  type: z.enum(["FLOOR", "ROOM", "STORE"]).optional(),
  categoryId: z.string().uuid().optional(),
});

export type CustomFieldDefinition = z.infer<typeof customFieldSchema>;

export const stockMovementTypeSchema = z.enum([
  "OPENING",
  "RECEIPT",
  "ISSUE",
  "RETURN",
  "ADJUSTMENT",
  "WRITE_OFF",
]);

export const stockMovementSchema = z
  .object({
    itemId: z.string().uuid(),
    locationId: z.string().uuid(),
    type: stockMovementTypeSchema,
    quantity: z.number().int(),
    reason: z.string().trim().max(500).optional(),
    referenceType: z.string().trim().max(80).optional(),
    referenceId: z.string().uuid().optional(),
  })
  .refine((value) => {
    if (value.quantity === 0) return false;
    if (
      (value.type === "OPENING" ||
        value.type === "RECEIPT" ||
        value.type === "RETURN") &&
      value.quantity <= 0
    )
      return false;
    if (
      (value.type === "ISSUE" || value.type === "WRITE_OFF") &&
      value.quantity >= 0
    )
      return false;
    if (
      (value.type === "ADJUSTMENT" || value.type === "WRITE_OFF") &&
      !value.reason?.trim()
    )
      return false;
    return true;
  }, "Quantity sign or reason does not match the movement type");

export const stockMovementListQuerySchema = userListQuerySchema.extend({
  itemId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  type: stockMovementTypeSchema.optional(),
});

export type StockMovementListQuery = z.infer<
  typeof stockMovementListQuerySchema
>;

export const stockCountSchema = z.object({
  itemId: z.string().uuid(),
  locationId: z.string().uuid(),
  countedQuantity: z.number().int(),
});

export type StockCountInput = z.infer<typeof stockCountSchema>;

export const stockCountIdSchema = z.string().uuid();

export type StockCountId = z.infer<typeof stockCountIdSchema>;

export * from "./assets.js";
export * from "./allocations.js";
export * from "./import.js";
export * from "./reports.js";
export * from "./requests.js";
export * from "./lifecycle.js";
export * from "./maintenance.js";
