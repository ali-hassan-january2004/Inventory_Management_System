import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";

export type Actor = { userId: string; roles: string[] };

export type MaintenanceTicketInput = {
  assetId: string;
  reportedById: string;
  departmentId?: string | null;
  des… [trimmed]