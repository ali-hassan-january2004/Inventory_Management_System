import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import * as xlsx from "xlsx";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import {
  generateImportTemplate,
  importFromExcel,
  isXlsxBuffer,
  parseImportSheet,
} from "../dist/modules/import/service.js";
import { getStockBalance } from "../dist/modules/stock/service.js";

function makeWorkbook(sheetName, rows) {
  const wb = xlsx.utils.book_new();
  const ws = xlsx.utils.json_to_sheet(rows);
  xlsx.utils.book_append_sheet(wb, ws, sheetName);
  return Buffer.from(xlsx.write(wb, { type: "buffer", bookType: "xlsx" }));
}

test("Import templates: generate valid xlsx workbooks for all four types", () => {
  for (const type of ["people", "items", "assets", "opening_stock"]) {
    const buffer = generateImportTemplate(type);
    assert.equal(isXlsxBuffer(buffer), true);
    const parsed = parseImportSheet(buffer, type);
    assert.equal(parsed.error, undefined);
    assert.ok(parsed.rows.length >= 1);
  }
});

test("Import parsing: rejects non-xlsx payloads and missing required columns", () => {
  assert.equal(isXlsxBuffer(Buffer.from("not an excel file")), false);
  const badMagic = parseImportSheet(Buffer.from("plain text"), "assets");
  assert.ok(badMagic.error);

  const missingCols = makeWorkbook("Assets", [{ Foo: "bar" }]);
  const parsed = parseImportSheet(missingCols, "assets");
  assert.match(parsed.error ?? "", /Missing required column/i);
});

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test(
  "Phase 7 import: AC-05 all-or-nothing validation and valid imports with audit logs",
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
    const actorPerson = await db.person.create({
      data: {
        employeeCode: `IMP-ACTOR-${suffix}`,
        name: "Import Admin",
      },
    });
    const actor = await db.user.create({
      data: {
        personId: actorPerson.id,
        email: `imp-${suffix}@example.test`,
        passwordHash: "integration-test-hash",
      },
    });
    const dept = await db.department.create({
      data: { name: `ImpDept-${suffix}` },
    });
    const loc = await db.location.create({
      data: { name: `ImpStore-${suffix}`, type: "STORE" },
    });
    const assetCat = await db.category.create({
      data: {
        name: `ImpLaptop-${suffix}`,
        code: `IL${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "ASSET",
        ownerRoleId: roleIt.id,
      },
    });
    const qtyCat = await db.category.create({
      data: {
        name: `ImpPaper-${suffix}`,
        code: `IP${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "QUANTITY",
        ownerRoleId: roleSt.id,
      },
    });

    try {
      // AC-05: One bad row aborts the entire people import
      const badPeople = makeWorkbook("People", [
        {
          "Employee Code": `P7-OK-${suffix}`,
          Name: "Should Not Exist",
          Department: dept.name,
        },
        {
          "Employee Code": `P7-BAD-${suffix}`,
          Name: "Bad Dept Person",
          Department: "NonExistentDepartment",
        },
      ]);
      const badPeopleResult = await importFromExcel(
        db,
        "people",
        badPeople,
        actor.id,
        ["SA"],
      );
      assert.equal(badPeopleResult.ok, false);
      assert.equal(badPeopleResult.importedCount, 0);
      assert.equal(badPeopleResult.errors[0]?.row, 3);
      assert.equal(
        await db.person.findUnique({
          where: { employeeCode: `P7-OK-${suffix}` },
        }),
        null,
      );

      // Valid people import
      const goodPeople = makeWorkbook("People", [
        {
          "Employee Code": `P7-EMP-${suffix}`,
          Name: "Valid Employee",
          Department: dept.name,
          Type: "EMPLOYEE",
          Status: "ACTIVE",
          "Join Date": "2026-01-10",
        },
      ]);
      const peopleResult = await importFromExcel(
        db,
        "people",
        goodPeople,
        actor.id,
        ["SA"],
      );
      assert.equal(peopleResult.ok, true);
      assert.equal(peopleResult.importedCount, 1);

      // Valid items import
      const itemsWb = makeWorkbook("Items", [
        {
          "Category Code": assetCat.code,
          Name: `ImpDell-${suffix}`,
          Brand: "Dell",
          Model: "5450",
          Unit: "each",
          "Reorder Level": 0,
        },
        {
          "Category Code": qtyCat.code,
          Name: `ImpReam-${suffix}`,
          Brand: "Double A",
          Unit: "ream",
          "Reorder Level": 5,
        },
      ]);
      const itemsResult = await importFromExcel(
        db,
        "items",
        itemsWb,
        actor.id,
        ["SA"],
      );
      assert.equal(itemsResult.ok, true);
      assert.equal(itemsResult.importedCount, 2);

      const laptopItem = await db.item.findFirstOrThrow({
        where: { name: `ImpDell-${suffix}` },
      });
      const paperItem = await db.item.findFirstOrThrow({
        where: { name: `ImpReam-${suffix}` },
      });

      // Asset import with duplicate tag inside file saves nothing
      const tagNum = String(
        (Number.parseInt(suffix.slice(0, 6), 16) % 90000) + 10000,
      );
      const dupAssetWb = makeWorkbook("Assets", [
        {
          Tag: `LAP-${tagNum}`,
          Item: laptopItem.name,
          Serial: `S1-${suffix}`,
          Location: loc.name,
          Cost: 200000,
        },
        {
          Tag: `LAP-${tagNum}`,
          Item: laptopItem.name,
          Serial: `S2-${suffix}`,
          Location: loc.name,
        },
      ]);
      const dupAssetResult = await importFromExcel(
        db,
        "assets",
        dupAssetWb,
        actor.id,
        ["SA"],
      );
      assert.equal(dupAssetResult.ok, false);
      assert.equal(
        await db.asset.findUnique({ where: { tag: `LAP-${tagNum}` } }),
        null,
      );

      // Valid asset import
      const goodAssetWb = makeWorkbook("Assets", [
        {
          Tag: `LAP-${tagNum}`,
          Item: laptopItem.name,
          Serial: `S1-${suffix}`,
          Location: loc.name,
          Cost: 200000,
          "Purchase Date": "2026-01-01",
          "Warranty End": "2027-01-01",
        },
      ]);
      const goodAssetResult = await importFromExcel(
        db,
        "assets",
        goodAssetWb,
        actor.id,
        ["SA"],
      );
      assert.equal(goodAssetResult.ok, true);
      assert.equal(goodAssetResult.importedCount, 1);

      // Valid opening stock import
      const stockWb = makeWorkbook("OpeningStock", [
        {
          Item: paperItem.name,
          Location: loc.name,
          Quantity: 25,
          Reason: "Opening balance test",
        },
      ]);
      const stockResult = await importFromExcel(
        db,
        "opening_stock",
        stockWb,
        actor.id,
        ["SA"],
      );
      assert.equal(stockResult.ok, true);
      assert.equal(stockResult.importedCount, 1);
      assert.equal(await getStockBalance(db, paperItem.id, loc.id), 25);

      const audits = await db.auditLog.findMany({
        where: {
          actorId: actor.id,
          action: {
            in: [
              "person.imported",
              "item.imported",
              "asset.imported",
              "stock_movement.created",
            ],
          },
        },
      });
      assert.ok(audits.length >= 5);
    } finally {
      await db.$disconnect();
    }
  },
);
