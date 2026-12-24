import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import {
  createMaintenanceTicket,
  updateMaintenanceTicketStatus,
  createRepairHistory,
  lis… [trimmed]