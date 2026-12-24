import { z } from "zod";

export const maintenanceTicketStatusSchema = z.enum([
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const createMaintenanceTicketSchema = z.object({
  assetId: z.string().uuid(),
  reportedById: z.string().uuid(),
  departmentId: z.string().u… [trimmed]