import argon2 from "argon2";
import { createHash } from "node:crypto";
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
  const roleIds = new Map();
  for (const [code, name, description] of roles) {
    const role = await prisma.role.upsert({
      where: { code },
      create: { code, name, description },
      update: { name, description },
    });
    roleIds.set(code, role.id);
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD;
  if (Boolean(adminEmail) !== Boolean(adminPassword)) {
    throw new Error(
      "Set both SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD to seed the first Super Admin",
    );
  }

  if (adminEmail && adminPassword) {
    if (
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(adminEmail) ||
      adminPassword.length < 10
    ) {
      throw new Error(
        "The initial Super Admin email or password does not meet the required format",
      );
    }

    const existing = await prisma.user.findUnique({
      where: { email: adminEmail },
    });
    if (existing) {
      for (const code of ["SA", "EM"]) {
        const roleId = roleIds.get(code);
        if (!roleId) throw new Error("Required seed role is missing");
        await prisma.userRole.upsert({
          where: { userId_roleId: { userId: existing.id, roleId } },
          create: { userId: existing.id, roleId },
          update: {},
        });
      }
    } else {
      const passwordHash = await argon2.hash(adminPassword, {
        type: argon2.argon2id,
      });
      const employeeCode = `BOOTSTRAP-${createHash("sha256").update(adminEmail).digest("hex").slice(0, 16)}`;
      await prisma.$transaction(async (transaction) => {
        const person = await transaction.person.create({
          data: { employeeCode, name: "Initial Super Admin" },
        });
        const user = await transaction.user.create({
          data: {
            personId: person.id,
            email: adminEmail,
            passwordHash,
            mustChangePassword: true,
            roles: {
              createMany: {
                data: ["SA", "EM"].map((code) => {
                  const roleId = roleIds.get(code);
                  if (!roleId) throw new Error("Required seed role is missing");
                  return { roleId };
                }),
              },
            },
          },
        });
        await transaction.auditLog.create({
          data: {
            action: "user.seeded",
            entity: "user",
            entityId: user.id,
            after: {
              email: adminEmail,
              roles: ["SA", "EM"],
              mustChangePassword: true,
            },
          },
        });
      });
    }
  }
} finally {
  await prisma.$disconnect();
}
