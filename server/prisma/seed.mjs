import { PrismaPg } from "@prisma/adapter-pg";
import process from "node:process";
import { PrismaClient } from "../dist/generated/prisma/client.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString:
      process.env.DATABASE_URL ??
      "postgresql://ims:ims@localhost:5432/ims?schema=public",
  }),
});

const roles = [
  ["SA", "Super Admin", "Settings, users, roles, and all data"],
  ["IT", "IT Admin", "IT assets, components, licenses, and maintenance"],
  ["ST", "Store Officer", "Stock, non-IT assets, issue, return, and counts"],
  ["HR", "HR", "People, onboarding, and exit"],
  ["DH", "Department Head", "Department approvals and holdings"],
  ["PR", "Procurement", "Vendors, quotations, and purchase orders"],
  ["FN", "Finance", "Invoices, depreciation, budgets, and approvals"],
  ["MG", "Management", "Top-level approvals and dashboards"],
  ["EM", "Employee", "Own items, requests, and fault reports"],
  ["AU", "Auditor", "Read-only access and physical verification"],
];

try {
  for (const [code, name, description] of roles) {
    await prisma.role.upsert({
      where: { code },
      create: { code, name, description },
      update: { name, description },
    });
  }
} finally {
  await prisma.$disconnect();
}
