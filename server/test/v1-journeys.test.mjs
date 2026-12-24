import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import argon2 from "argon2";
import * as xlsx from "xlsx";
import { createApp } from "../dist/app.js";
import { PrismaClient } from "../dist/generated/prisma/client.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;

function makeWorkbookBuffer(sheetName, rows) {
  const wb = xlsx.utils.book_new();
  const ws = xlsx.utils.json_to_sheet(rows);
  xlsx.utils.book_append_sheet(wb, ws, sheetName);
  return Buffer.from(xlsx.write(wb, { type: "buffer", bookType: "xlsx" }));
}

function cookieFromResponse(response) {
  const setCookie = response.headers.getSetCookie?.() ?? [];
  const raw = setCookie.find((entry) => entry.includes("__Host-ims_session="));
  return raw ? raw.split(";")[0] : "";
}

test(
  "v1.0 end-to-end API journey: login, import, stock, asset, allocation, return, reports, permissions",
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
    const password = "StrongPassword123!";
    const passwordHash = await argon2.hash(password);

    const saRole = await db.role.upsert({
      where: { code: "SA" },
      create: { code: "SA", name: "Super Admin" },
      update: {},
    });
    const emRole = await db.role.upsert({
      where: { code: "EM" },
      create: { code: "EM", name: "Employee" },
      update: {},
    });
    const itRole = await db.role.upsert({
      where: { code: "IT" },
      create: { code: "IT", name: "IT Admin" },
      update: {},
    });
    const stRole = await db.role.upsert({
      where: { code: "ST" },
      create: { code: "ST", name: "Store Officer" },
      update: {},
    });

    const saPerson = await db.person.create({
      data: { employeeCode: `E2E-SA-${suffix}`, name: "E2E Admin" },
    });
    const saUser = await db.user.create({
      data: {
        personId: saPerson.id,
        email: `e2e-sa-${suffix}@example.test`,
        passwordHash,
        mustChangePassword: false,
      },
    });
    await db.userRole.create({
      data: { userId: saUser.id, roleId: saRole.id },
    });

    const emPerson = await db.person.create({
      data: { employeeCode: `E2E-EM-${suffix}`, name: "E2E Employee" },
    });
    const emUser = await db.user.create({
      data: {
        personId: emPerson.id,
        email: `e2e-em-${suffix}@example.test`,
        passwordHash,
        mustChangePassword: false,
      },
    });
    await db.userRole.create({
      data: { userId: emUser.id, roleId: emRole.id },
    });

    const dept = await db.department.create({
      data: { name: `E2E-Dept-${suffix}` },
    });
    const loc = await db.location.create({
      data: { name: `E2E-Store-${suffix}`, type: "STORE" },
    });
    const assetCat = await db.category.create({
      data: {
        name: `E2E-Laptops-${suffix}`,
        code: `EL${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "ASSET",
        ownerRoleId: itRole.id,
      },
    });
    const qtyCat = await db.category.create({
      data: {
        name: `E2E-Supplies-${suffix}`,
        code: `ES${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "QUANTITY",
        ownerRoleId: stRole.id,
      },
    });

    const app = createApp(db);
    const server = await new Promise((resolve) => {
      const listener = app.listen(0, () => resolve(listener));
    });
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

    const { Blob, FormData, fetch } = globalThis;
    try {
      // Login SA
      const saLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: saUser.email, password }),
      });
      assert.equal(saLogin.status, 200);
      const saCookie = cookieFromResponse(saLogin);
      const { csrfToken: saCsrf } = await saLogin.json();

      // Login EM
      const emLogin = await fetch(`${baseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: emUser.email, password }),
      });
      assert.equal(emLogin.status, 200);
      const emCookie = cookieFromResponse(emLogin);
      const { csrfToken: emCsrf } = await emLogin.json();

      // EM cannot import or view stock-ledger report (403)
      const emLedgerRes = await fetch(`${baseUrl}/reports/stock-ledger`, {
        headers: { Cookie: emCookie },
      });
      assert.equal(emLedgerRes.status, 403);

      const emTemplateRes = await fetch(`${baseUrl}/imports/assets/template`, {
        headers: { Cookie: emCookie },
      });
      assert.equal(emTemplateRes.status, 403);

      // SA downloads import template
      const templateRes = await fetch(`${baseUrl}/imports/assets/template`, {
        headers: { Cookie: saCookie },
      });
      assert.equal(templateRes.status, 200);
      assert.match(
        templateRes.headers.get("content-type") ?? "",
        /spreadsheetml/,
      );

      // SA imports items
      const itemForm = new FormData();
      itemForm.append(
        "file",
        new Blob(
          [
            makeWorkbookBuffer("Items", [
              {
                "Category Code": assetCat.code,
                Name: `E2E-Laptop-${suffix}`,
                Unit: "each",
                "Reorder Level": 0,
              },
              {
                "Category Code": qtyCat.code,
                Name: `E2E-Paper-${suffix}`,
                Unit: "ream",
                "Reorder Level": 5,
              },
            ]),
          ],
          {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ),
        "items.xlsx",
      );
      const itemImportRes = await fetch(`${baseUrl}/imports/items`, {
        method: "POST",
        headers: { Cookie: saCookie, "X-CSRF-Token": saCsrf },
        body: itemForm,
      });
      assert.equal(itemImportRes.status, 201);

      // SA imports an asset
      const tagNum = String(
        (Number.parseInt(suffix.slice(0, 6), 16) % 80000) + 10000,
      );
      const tag = `E2E-${tagNum}`;
      const assetForm = new FormData();
      assetForm.append(
        "file",
        new Blob(
          [
            makeWorkbookBuffer("Assets", [
              {
                Tag: tag,
                Item: `E2E-Laptop-${suffix}`,
                Serial: `SER-${suffix}`,
                Location: loc.name,
                Cost: 180000,
              },
            ]),
          ],
          {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          },
        ),
        "assets.xlsx",
      );
      const assetImportRes = await fetch(`${baseUrl}/imports/assets`, {
        method: "POST",
        headers: { Cookie: saCookie, "X-CSRF-Token": saCsrf },
        body: assetForm,
      });
      assert.equal(assetImportRes.status, 201);

      const asset = await db.asset.findUniqueOrThrow({ where: { tag } });

      // SA issues asset to EM, EM acknowledges, SA checks reports, SA returns
      const allocRes = await fetch(`${baseUrl}/allocations`, {
        method: "POST",
        headers: {
          Cookie: saCookie,
          "X-CSRF-Token": saCsrf,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ assetId: asset.id, personId: emPerson.id }),
      });
      assert.equal(allocRes.status, 201);
      const alloc = await allocRes.json();

      const ackRes = await fetch(
        `${baseUrl}/allocations/${alloc.id}/acknowledge`,
        {
          method: "POST",
          headers: {
            Cookie: emCookie,
            "X-CSRF-Token": emCsrf,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({}),
        },
      );
      assert.equal(ackRes.status, 200);

      // Dashboard & holdings reflect the active allocation
      const dashRes = await fetch(`${baseUrl}/reports/dashboard`, {
        headers: { Cookie: saCookie },
      });
      assert.equal(dashRes.status, 200);
      const dash = await dashRes.json();
      assert.ok(dash.activeAllocations >= 1);

      const holdingsRes = await fetch(
        `${baseUrl}/reports/holdings?groupBy=person&search=${encodeURIComponent(tag)}`,
        { headers: { Cookie: saCookie } },
      );
      assert.equal(holdingsRes.status, 200);
      const holdings = await holdingsRes.json();
      assert.equal(holdings.total, 1);

      // Holdings Excel export
      const exportRes = await fetch(
        `${baseUrl}/reports/holdings/export?search=${encodeURIComponent(tag)}`,
        { headers: { Cookie: saCookie } },
      );
      assert.equal(exportRes.status, 200);

      // Return asset
      const returnRes = await fetch(
        `${baseUrl}/allocations/${alloc.id}/return`,
        {
          method: "POST",
          headers: {
            Cookie: saCookie,
            "X-CSRF-Token": saCsrf,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ returnedQuantity: 1, condition: "Good" }),
        },
      );
      assert.equal(returnRes.status, 200);

      // Asset history endpoint returns audit entries
      const histRes = await fetch(
        `${baseUrl}/reports/asset-history/${asset.id}`,
        { headers: { Cookie: saCookie } },
      );
      assert.equal(histRes.status, 200);
      const hist = await histRes.json();
      assert.equal(hist.asset.tag, tag);
      assert.ok(hist.audits.length >= 1);

      // Prevent unused warning for dept
      assert.ok(dept.id);
    } finally {
      server.close();
      await db.$disconnect();
    }
  },
);
