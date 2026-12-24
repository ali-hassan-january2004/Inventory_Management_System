import { z } from "zod";

export const maintenanceTicketStatusSchema = z.enum([
  "OPEN",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const maintenanceScheduleFrequencySchema = z.enum([
  "DAILY",
  "WEEKLY",
  "MONTHLY",
  "ANNUAL",
]);

export const createMaintenanceTicketSchema = z.object… [trimmed]