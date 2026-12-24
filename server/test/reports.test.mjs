import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { createAllocation } from "../dist/modules/allocation/service.js";
import { registerAsset } from "../dist/modules/assets/service.js";
import { isXlsxBuffer } from "../dist/modules/import/service.js";
import {
  generateHoldingsExcel,
  getAssetExpiries,
  getDashboardSummary,
  getHoldings,
  getIdleAssets,
  getLowStock,
  getScopedAssetHistory,
  getStockLedger,
  resolveActorScope,
} from "../dist/modules/reports/service.js";
import { recordStockMovement } from "../dist/modules/stock/service.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test(
  "Phase 7 reports: dashboard, role-scoped holdings, low stock, idle assets, expiries, ledger and export",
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
    const roleIt = await db.role.upsert({
      where: { code: "IT" },
      create: { code: "IT", name: "IT Admin" },
      update: {},
    });
    const roleSt = await db.role.upsert({
      where: { code: "ST" },
      create: { code: "ST", name: "Store Officer" },
      update: {},
    });
    const deptA = await db.department.create({
      data: { name: `RptDeptA-${suffix}` },
    });
    const deptB = await db.department.create({
      data: { name: `RptDeptB-${suffix}` },
    });
    const personA = await db.person.create({
      data: {
        employeeCode: `RPT-A-${suffix}`,
        name: `Alice ${suffix}`,
        departmentId: deptA.id,
      },
    });
    const personB = await db.person.create({
      data: {
        employeeCode: `RPT-B-${suffix}`,
        name: `Bob ${suffix}`,
        departmentId: deptB.id,
      },
    });
    await db.department.update({
      where: { id: deptA.id },
      data: { headPersonId: personA.id },
    });
    const userA = await db.user.create({
      data: {
        personId: personA.id,
        email: `rpt-a-${suffix}@example.test`,
        passwordHash: "integration-test-hash",
      },
    });
    const userB = await db.user.create({
      data: {
        personId: personB.id,
        email: `rpt-b-${suffix}@example.test`,
        passwordHash: "integration-test-hash",
      },
    });
    const assetCat = await db.category.create({
      data: {
        name: `RptAssetCat-${suffix}`,
        code: `RA${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "ASSET",
        ownerRoleId: roleIt.id,
      },
    });
    const qtyCat = await db.category.create({
      data: {
        name: `RptQtyCat-${suffix}`,
        code: `RQ${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "QUANTITY",
        ownerRoleId: roleSt.id,
      },
    });
    const assetItem = await db.item.create({
      data: { name: `RptLaptop-${suffix}`, categoryId: assetCat.id },
    });
    const qtyItem = await db.item.create({
      data: {
        name: `RptToner-${suffix}`,
        categoryId: qtyCat.id,
        reorderLevel: 10,
      },
    });
    const location = await db.location.create({
      data: { name: `RptStore-${suffix}`, type: "STORE" },
    });
    const baseNum = (Number.parseInt(suffix.slice(0, 6), 16) % 80000) + 10000;
    const tagAssigned = `RPT-${baseNum}`;
    const tagIdle = `RPT-${baseNum + 1}`;

    try {
      const soon = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)
        .toISOString()
        .slice(0, 10);
      const assignedAsset = await registerAsset(db, userA.id, {
        itemId: assetItem.id,
        tag: tagAssigned,
        cost: 150000,
        warrantyEnd: soon,
        locationId: location.id,
      });
      const idleAsset = await registerAsset(db, userA.id, {
        itemId: assetItem.id,
        tag: tagIdle,
        cost: 100000,
        locationId: location.id,
      });
      await db.asset.update({
        where: { id: idleAsset.id },
        data: { updatedAt: new Date(Date.now() - 45 * 24 * 60 * 60 * 1000) },
      });

      await createAllocation(db, userA.id, {
        assetId: assignedAsset.id,
        personId: personA.id,
      });
      await recordStockMovement(db, {
        itemId: qtyItem.id,
        locationId: location.id,
        type: "OPENING",
        quantity: 4,
        actorId: userA.id,
      });

      const saScope = await resolveActorScope(db, {
        userId: userA.id,
        roles: ["SA"],
      });
      const emScope = await resolveActorScope(db, {
        userId: userB.id,
        roles: ["EM"],
      });
      const dhScope = await resolveActorScope(db, {
        userId: userA.id,
        roles: ["DH"],
      });

      // Dashboard summary
      const dashboard = await getDashboardSummary(db, saScope, {
        idleDays: 30,
        expiryDays: 60,
      });
      assert.ok(dashboard.totalAssets >= 2);
      assert.equal(typeof dashboard.totalValue, "number");
      assert.ok(dashboard.lowStock && dashboard.lowStock.count >= 1);
      assert.ok(dashboard.idleAssets && dashboard.idleAssets.count >= 1);
      assert.ok(dashboard.expiringWarranties.count >= 1);

      // EM dashboard hides admin-only blocks
      const emDashboard = await getDashboardSummary(db, emScope, {
        idleDays: 30,
        expiryDays: 60,
      });
      assert.equal(emDashboard.scope, "own");
      assert.equal(emDashboard.totalValue, null);
      assert.equal(emDashboard.idleAssets, null);
      assert.equal(emDashboard.lowStock, null);
      assert.equal(emDashboard.recentAuditLogs, null);

      // Holdings by person and department
      const byPerson = await getHoldings(db, saScope, {
        groupBy: "person",
        page: 1,
        limit: 20,
        search: tagAssigned,
      });
      assert.equal(byPerson.total, 1);
      assert.equal(byPerson.items[0]?.name, personA.name);

      const byDept = await getHoldings(db, dhScope, {
        groupBy: "department",
        page: 1,
        limit: 20,
        search: tagAssigned,
      });
      assert.equal(byDept.total, 1);
      assert.equal(byDept.items[0]?.name, deptA.name);

      // EM cannot see other person's asset holdings
      const emHoldings = await getHoldings(db, emScope, {
        groupBy: "all",
        page: 1,
        limit: 20,
        search: tagAssigned,
      });
      assert.equal(emHoldings.total, 0);

      // Low stock, idle, expiries, ledger
      const lowStock = await getLowStock(db, {
        page: 1,
        limit: 20,
        search: qtyItem.name,
      });
      assert.equal(lowStock.total, 1);
      assert.equal(lowStock.items[0]?.balance, 4);

      const idle = await getIdleAssets(db, {
        idleDays: 30,
        page: 1,
        limit: 20,
        search: tagIdle,
      });
      assert.equal(idle.total, 1);

      const expiries = await getAssetExpiries(db, saScope, {
        days: 30,
        page: 1,
        limit: 20,
        search: tagAssigned,
      });
      assert.equal(expiries.total, 1);

      const ledger = await getStockLedger(db, {
        page: 1,
        limit: 20,
        search: qtyItem.name,
      });
      assert.equal(ledger.total, 1);
      assert.equal(ledger.items[0]?.quantity, 4);

      // Asset history scoping
      const history = await getScopedAssetHistory(
        db,
        saScope,
        assignedAsset.id,
      );
      assert.equal(history.asset.tag, tagAssigned);
      assert.ok(history.audits.length >= 1);
      await assert.rejects(
        getScopedAssetHistory(db, emScope, assignedAsset.id),
      );

      // Excel export produces valid .xlsx workbook
      const excel = await generateHoldingsExcel(db, saScope, {
        groupBy: "all",
        page: 1,
        limit: 100,
        search: tagAssigned,
      });
      assert.equal(isXlsxBuffer(excel), true);
    } finally {
      await db.$disconnect();
    }
  },
);
