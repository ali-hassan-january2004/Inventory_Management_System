import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { createApp } from "../dist/app.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;

test(
  "master data validation, permissions, audit history, and secure item photos",
  {
    skip:
      !databaseUrl &&
      "Set IMS_TEST_DATABASE_URL to a disposable PostgreSQL database",
  },
  async (suite) => {
    const database = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });
    await database.$connect();
    const uploads = [];
    const imageStorage = {
      async upload(bytes, format, publicId) {
        uploads.push({ bytes, format, publicId });
        return { publicId: `private/${publicId}`, format };
      },
      signedUrl(image) {
        return `https://private.example.test/${encodeURIComponent(image.publicId)}?expires=300`;
      },
      async remove(image) {
        uploads.push({ removed: image.publicId });
      },
    };
    const server = createApp(database, imageStorage).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    const suffix = randomUUID();
    const password = "Master-Data-Password-42";
    const codes = ["SA", "HR", "IT", "ST", "DH", "EM"];
    const roleRows = await Promise.all(
      codes.map((code) =>
        database.role.upsert({
          where: { code },
          create: {
            code,
            name: {
              SA: "Super Admin",
              HR: "HR",
              IT: "IT Admin",
              ST: "Store Officer",
              DH: "Department Head",
              EM: "Employee",
            }[code],
          },
          update: {},
        }),
      ),
    );

    async function makeUser(code, label = code) {
      const person = await database.person.create({
        data: {
          employeeCode: `${code}-${suffix}-${label}`,
          name: `${label} ${code}`,
        },
      });
      const role = roleRows.find((entry) => entry.code === code);
      const user = await database.user.create({
        data: {
          personId: person.id,
          email: `${code.toLowerCase()}-${label}-${suffix}@example.test`,
          passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
          mustChangePassword: false,
          roles: { create: { roleId: role.id } },
        },
      });
      return { person, user };
    }

    const sa = await makeUser("SA", "admin");
    const hr = await makeUser("HR", "hr");
    const it = await makeUser("IT", "it");
    const store = await makeUser("ST", "store");
    const employee = await makeUser("EM", "employee");
    const departmentHead = await makeUser("DH", "head");
    const ownDepartment = await database.department.create({
      data: {
        name: `Own ${suffix}`,
        headPersonId: departmentHead.person.id,
      },
    });
    await database.person.update({
      where: { id: departmentHead.person.id },
      data: { departmentId: ownDepartment.id },
    });

    async function call(
      path,
      { method = "GET", body, cookie, csrf, origin, contentType } = {},
    ) {
      const headers = {};
      if (body !== undefined)
        headers["content-type"] = contentType ?? "application/json";
      if (cookie) headers.cookie = cookie;
      if (csrf) headers["x-csrf-token"] = csrf;
      if (origin) headers.origin = origin;
      const response = await globalThis.fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body:
          body === undefined
            ? undefined
            : body instanceof Buffer
              ? body
              : JSON.stringify(body),
      });
      const data =
        response.status === 204
          ? undefined
          : await response.json().catch(() => ({}));
      return { data, response };
    }

    async function login(user) {
      const result = await call("/auth/login", {
        method: "POST",
        body: { email: user.email, password },
        contentType: "application/json",
        origin: "http://localhost:5173",
      });
      return {
        ...result,
        cookie: result.response.headers.get("set-cookie")?.split(";")[0],
      };
    }

    const actors = {};
    for (const code of ["SA", "HR", "IT", "ST", "EM", "DH"]) {
      const account = {
        SA: sa,
        HR: hr,
        IT: it,
        ST: store,
        EM: employee,
        DH: departmentHead,
      }[code];
      actors[code] = await login(account.user);
      assert.equal(actors[code].response.status, 200);
    }

    async function mutate(actor, path, method, body) {
      return call(path, {
        method,
        body,
        cookie: actor.cookie,
        csrf: actor.data.csrfToken,
        origin: "http://localhost:5173",
      });
    }

    try {
      await suite.test(
        "departments and people validate fields and scope department heads",
        async () => {
          const head = await makeUser("EM", "new-head");
          const created = await mutate(actors.HR, "/departments", "POST", {
            name: `Engineering ${suffix}`,
            headPersonId: head.person.id,
          });
          assert.equal(created.response.status, 201);
          assert.equal(created.data.department.head.id, head.person.id);
          const assigned = await database.person.findUnique({
            where: { id: head.person.id },
          });
          assert.equal(assigned.departmentId, created.data.department.id);

          const invalidDates = await mutate(actors.HR, "/people", "POST", {
            employeeCode: `BAD-${suffix}`,
            name: "Invalid Dates",
            type: "EMPLOYEE",
            status: "ACTIVE",
            joinDate: "2026-10-10",
            endDate: "2026-09-01",
          });
          assert.equal(invalidDates.response.status, 400);
          const noEmployeeAccess = await call("/people", {
            cookie: actors.EM.cookie,
          });
          assert.equal(noEmployeeAccess.response.status, 403);
          const hrCreates = await mutate(actors.HR, "/people", "POST", {
            employeeCode: `P-${suffix}`,
            name: "Support Person",
            designation: "Technician",
            type: "SUPPORT",
            status: "ACTIVE",
          });
          assert.equal(hrCreates.response.status, 201);

          const own = await call("/departments", { cookie: actors.DH.cookie });
          assert.deepEqual(
            own.data.items.map((item) => item.id),
            [ownDepartment.id],
          );
          const ownPeople = await call("/people", { cookie: actors.DH.cookie });
          assert.ok(
            ownPeople.data.items.every(
              (person) => person.departmentId === ownDepartment.id,
            ),
          );
        },
      );

      await suite.test(
        "locations enforce a valid hierarchy and preserve parent relationships",
        async () => {
          const floor = await mutate(actors.IT, "/locations", "POST", {
            name: `Floor ${suffix}`,
            type: "FLOOR",
          });
          assert.equal(floor.response.status, 201);
          const room = await mutate(actors.IT, "/locations", "POST", {
            name: `Room ${suffix}`,
            type: "ROOM",
            parentId: floor.data.location.id,
          });
          assert.equal(room.response.status, 201);
          const invalidRoom = await mutate(actors.IT, "/locations", "POST", {
            name: `Nested room ${suffix}`,
            type: "ROOM",
            parentId: room.data.location.id,
          });
          assert.equal(invalidRoom.response.status, 400);
          const cycle = await mutate(
            actors.IT,
            `/locations/${floor.data.location.id}`,
            "PATCH",
            {
              type: "ROOM",
              parentId: room.data.location.id,
            },
          );
          assert.equal(cycle.response.status, 400);
        },
      );

      await suite.test(
        "category ownership, item deactivation, and private photos are enforced",
        async () => {
          const createdCategory = await mutate(
            actors.IT,
            "/categories",
            "POST",
            {
              name: `IT Equipment ${suffix}`,
              code: `IT-${suffix}`,
              trackingType: "ASSET",
              returnable: true,
              ownerRoleCode: "IT",
              customFields: [
                {
                  key: "serial_note",
                  label: "Serial note",
                  type: "TEXT",
                  required: false,
                },
              ],
            },
          );
          assert.equal(createdCategory.response.status, 201);

          const duplicateFields = await mutate(
            actors.IT,
            "/categories",
            "POST",
            {
              name: `Invalid custom fields ${suffix}`,
              code: `DUP-${suffix}`,
              trackingType: "ASSET",
              ownerRoleCode: "IT",
              customFields: [
                {
                  key: "same_key",
                  label: "First",
                  type: "TEXT",
                  required: false,
                },
                {
                  key: "same_key",
                  label: "Second",
                  type: "NUMBER",
                  required: false,
                },
              ],
            },
          );
          assert.equal(duplicateFields.response.status, 400);

          const crossOwner = await mutate(actors.IT, "/categories", "POST", {
            name: `Store Equipment ${suffix}`,
            code: `ST-${suffix}`,
            trackingType: "QUANTITY",
            ownerRoleCode: "ST",
          });
          assert.equal(crossOwner.response.status, 403);
          const storeCategory = await mutate(actors.ST, "/categories", "POST", {
            name: `Store Equipment ${suffix}`,
            code: `ST-${suffix}`,
            trackingType: "QUANTITY",
            ownerRoleCode: "ST",
          });
          assert.equal(storeCategory.response.status, 201);

          const item = await mutate(actors.IT, "/items", "POST", {
            categoryId: createdCategory.data.category.id,
            name: `Laptop ${suffix}`,
            brand: "Example",
            model: "Model A",
            reorderLevel: 2,
          });
          assert.equal(item.response.status, 201);
          const imageBytes = Buffer.from([
            137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2,
          ]);
          const photo = await call(`/items/${item.data.item.id}/photo`, {
            method: "POST",
            body: imageBytes,
            contentType: "image/png",
            cookie: actors.IT.cookie,
            csrf: actors.IT.data.csrfToken,
            origin: "http://localhost:5173",
          });
          assert.equal(photo.response.status, 200);
          assert.match(
            photo.data.photoUrl,
            /^https:\/\/private\.example\.test\//,
          );
          assert.equal(uploads[0].format, "png");
          const storedItem = await database.item.findUnique({
            where: { id: item.data.item.id },
          });
          assert.equal(
            storedItem.photoPublicId,
            `private/${uploads[0].publicId}`,
          );
          assert.equal(storedItem.photoFormat, "png");
          const catalogue = await call("/items", { cookie: actors.EM.cookie });
          const listedItem = catalogue.data.items.find(
            (entry) => entry.id === item.data.item.id,
          );
          assert.match(
            listedItem.photoUrl,
            /^https:\/\/private\.example\.test\//,
          );
          const forbiddenUpload = await call(
            `/items/${item.data.item.id}/photo`,
            {
              method: "POST",
              body: imageBytes,
              contentType: "image/png",
              cookie: actors.EM.cookie,
              csrf: actors.EM.data.csrfToken,
              origin: "http://localhost:5173",
            },
          );
          assert.equal(forbiddenUpload.response.status, 403);

          const invalidPhoto = await call(`/items/${item.data.item.id}/photo`, {
            method: "POST",
            body: Buffer.from("not an image"),
            contentType: "image/png",
            cookie: actors.IT.cookie,
            csrf: actors.IT.data.csrfToken,
            origin: "http://localhost:5173",
          });
          assert.equal(invalidPhoto.response.status, 400);

          const deactivated = await mutate(
            actors.IT,
            `/items/${item.data.item.id}`,
            "PATCH",
            { isActive: false },
          );
          assert.equal(deactivated.response.status, 200);
          assert.equal(deactivated.data.item.isActive, false);
          const categoryDeactivated = await mutate(
            actors.IT,
            `/categories/${createdCategory.data.category.id}`,
            "PATCH",
            { isActive: false },
          );
          assert.equal(categoryDeactivated.response.status, 200);
          const itemInInactiveCategory = await mutate(
            actors.IT,
            "/items",
            "POST",
            {
              categoryId: createdCategory.data.category.id,
              name: `Unavailable ${suffix}`,
            },
          );
          assert.equal(itemInInactiveCategory.response.status, 400);
          const retained = await call("/items?active=false", {
            cookie: actors.EM.cookie,
          });
          assert.ok(
            retained.data.items.some((entry) => entry.id === item.data.item.id),
          );
          const auditEntry = await database.auditLog.findFirst({
            where: {
              entity: "item",
              entityId: item.data.item.id,
              action: "item.deactivated",
            },
          });
          assert.ok(auditEntry);
        },
      );

      await suite.test(
        "photo uploads reject bodies above five megabytes",
        async () => {
          const tooLarge = await call("/items/not-a-real-id/photo", {
            method: "POST",
            body: Buffer.alloc(5 * 1024 * 1024 + 1),
            contentType: "image/png",
            cookie: actors.IT.cookie,
            csrf: actors.IT.data.csrfToken,
            origin: "http://localhost:5173",
          });
          assert.equal(tooLarge.response.status, 413);
        },
      );
    } finally {
      const closed = new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
      server.closeAllConnections();
      await closed;
      await database.$disconnect();
    }
  },
);
