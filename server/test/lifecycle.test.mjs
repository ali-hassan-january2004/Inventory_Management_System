import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import {
  createAllocation,
  returnAllocation,
} from "../dist/modules/allocation/service.js";
import { registerAsset } from "../dist/modules/assets/service.js";
import { buildClearancePdf } from "../dist/modules/lifecycle/pdf.js";
import {
  completeClearance,
  createKit,
  disableDueExitLogins,
  evaluateClearanceItems,
  onboardPerson,
  startExit,
} from "../dist/modules/lifecycle/service.js";

test("Exit clearance rules: BR-06 / AC-08 block unresolved assets and returnable quantities", () => {
  const blocked = evaluateClearanceItems([
    {
      id: "a1",
      quantity: 1,
      returnedQuantity: 0,
      returnedAt: null,
      returnCondition: null,
      lossReportedAt: null,
      lossDhApprovedAt: null,
      lossOpsApprovedAt: null,
      asset: { id: "asset-1", tag: "LAP-00001", item: { name: "Laptop" } },
      item: null,
    },
  ]);
  assert.equal(blocked.canComplete, false);
  assert.equal(blocked.unresolvedAssets.length, 1);

  const allowed = evaluateClearanceItems([
    {
      id: "a2",
      quantity: 1,
      returnedQuantity: 1,
      returnedAt: new Date(),
      returnCondition: "Good",
      lossReportedAt: null,
      lossDhApprovedAt: null,
      lossOpsApprovedAt: null,
      asset: { id: "asset-2", tag: "LAP-00002", item: { name: "Monitor" } },
      item: null,
    },
    {
      id: "a3",
      quantity: 5,
      returnedQuantity: 0,
      returnedAt: null,
      returnCondition: null,
      lossReportedAt: null,
      lossDhApprovedAt: null,
      lossOpsApprovedAt: null,
      asset: null,
      item: {
        id: "item-1",
        name: "A4 Paper",
        category: { returnable: false },
      },
    },
  ]);
  assert.equal(allowed.canComplete, true);
  assert.equal(allowed.resolvedItems.length, 2);
});

test("Clearance PDF generator produces valid PDF 1.4 buffer", () => {
  const pdf = buildClearancePdf({
    employeeCode: "EMP-0042",
    name: "Test Employee (QA)",
    departmentName: "Engineering",
    designation: "Developer",
    exitDate: "2026-12-31",
    status: "COMPLETED",
    completedAt: "2026-12-31",
    loginDisabledAt: "2026-12-31",
    unresolvedItems: [],
    resolvedItems: [
      {
        label: "LAP-00001 - Dell Latitude",
        quantity: 1,
        resolution: "Returned (Good)",
      },
    ],
    notes: "Cleared cleanly.",
  });
  const text = pdf.toString("utf8");
  assert.equal(text.startsWith("%PDF-1.4"), true);
  assert.equal(text.includes("xref"), true);
  assert.equal(text.includes("%%EOF"), true);
  assert.equal(text.includes("EMP-0042"), true);
});

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test(
  "Phase 8 lifecycle: onboarding kit tasks, AC-08 clearance blocking, login disable on exit",
  {
    skip:
      !databaseUrl &&
      "Set IMS_TEST_DATABASE_URL to a disposable PostgreSQL database",
  },
  async () => {
    const db = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await db.$connect();
    const suffix = randomUUID().slice(0, 8);
    const itRole = await db.role.upsert({
      where: { code: "IT" },
      create: { code: "IT", name: "IT Admin" },
      update: {},
    });
    const hrPerson = await db.person.create({
      data: { employeeCode: `LC-HR-${suffix}`, name: "HR Officer" },
    });
    const hrUser = await db.user.create({
      data: {
        personId: hrPerson.id,
        email: `lc-hr-${suffix}@example.test`,
        passwordHash: "hash",
      },
    });
    const emp = await db.person.create({
      data: {
        employeeCode: `LC-EMP-${suffix}`,
        name: "Leaving Dev",
        designation: `Dev-${suffix}`,
      },
    });
    const empUser = await db.user.create({
      data: {
        personId: emp.id,
        email: `lc-emp-${suffix}@example.test`,
        passwordHash: "hash",
      },
    });
    const cat = await db.category.create({
      data: {
        name: `LcCat-${suffix}`,
        code: `LC${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "ASSET",
        returnable: true,
        ownerRoleId: itRole.id,
      },
    });
    const item = await db.item.create({
      data: { name: `LcLaptop-${suffix}`, categoryId: cat.id },
    });
    const tagNum = String(
      (Number.parseInt(suffix.slice(0, 6), 16) % 80000) + 10000,
    );
    const asset = await registerAsset(db, hrUser.id, {
      itemId: item.id,
      tag: `LCE-${tagNum}`,
    });

    try {
      // EMP-01 / EMP-02: Kit & onboarding task
      await createKit(db, hrUser.id, {
        designation: `Dev-${suffix}`,
        isActive: true,
        lines: [{ itemId: item.id, quantity: 1 }],
      });
      const onboarded = await onboardPerson(db, hrUser.id, emp.id, {});
      assert.equal(onboarded.request.status, "APPROVED");
      assert.equal(onboarded.request.sourceTag, "onboarding");

      // AC-08: Hold asset -> clearance blocked
      const alloc = await createAllocation(db, hrUser.id, {
        assetId: asset.id,
        personId: emp.id,
      });
      const today = new Date().toISOString().slice(0, 10);
      await startExit(db, hrUser.id, emp.id, { exitDate: today });
      await assert.rejects(completeClearance(db, hrUser.id, emp.id));

      // Login disabled immediately on due exit date
      await disableDueExitLogins(db);
      assert.equal(
        (await db.user.findUniqueOrThrow({ where: { id: empUser.id } })).status,
        "DISABLED",
      );

      // Return asset -> clearance completes
      await returnAllocation(db, hrUser.id, alloc.id, {
        returnedQuantity: 1,
        condition: "Good",
      });
      const completed = await completeClearance(db, hrUser.id, emp.id);
      assert.equal(completed.status, "COMPLETED");
    } finally {
      await db.$disconnect();
    }
  },
);
