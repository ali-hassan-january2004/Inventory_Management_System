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
