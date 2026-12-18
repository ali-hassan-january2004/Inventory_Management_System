import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import {
  getStockBalance,
  InsufficientStockError,
  recordStockMovement,
} from "../dist/modules/stock/service.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test(
  "PostgreSQL constraints protect inventory history and stock",
  {
    skip:
      !databaseUrl &&
      "Set IMS_TEST_DATABASE_URL to a disposable PostgreSQL database",
  },
  async (suite) => {
    const prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: databaseUrl }),
    });

    await prisma.$connect();

    async function createFixture(trackingType = "ASSET") {
      const role = await prisma.role.upsert({
        where: { code: "IT" },
        create: { code: "IT", name: "IT Admin" },
        update: {},
      });
      const suffix = randomUUID();
      const department = await prisma.department.create({
        data: { name: `Test ${suffix}` },
      });
      const person = await prisma.person.create({
        data: { employeeCode: `T-${suffix}`, name: "Test Person" },
      });
      const category = await prisma.category.create({
        data: {
          name: `Test ${suffix}`,
          code: `T-${suffix}`,
          trackingType,
          ownerRoleId: role.id,
        },
      });
      const item = await prisma.item.create({
        data: { name: `Test ${suffix}`, categoryId: category.id },
      });
      const location = await prisma.location.create({
        data: { name: `Test ${suffix}`, type: "STORE" },
      });

      return { category, department, item, location, person };
    }

    async function cleanupFixture(fixture) {
      const movements = await prisma.stockMovement.findMany({
        where: { itemId: fixture.item.id },
        select: { id: true },
      });
      await prisma.auditLog.deleteMany({
        where: { entityId: { in: movements.map((movement) => movement.id) } },
      });
      await prisma.allocation.deleteMany({
        where: {
          OR: [
            { itemId: fixture.item.id },
            { asset: { itemId: fixture.item.id } },
          ],
        },
      });
      await prisma.stockMovement.deleteMany({
        where: { itemId: fixture.item.id },
      });
      await prisma.stockLock.deleteMany({ where: { itemId: fixture.item.id } });
      await prisma.asset.deleteMany({ where: { itemId: fixture.item.id } });
      await prisma.item.delete({ where: { id: fixture.item.id } });
      await prisma.category.delete({ where: { id: fixture.category.id } });
      await prisma.location.delete({ where: { id: fixture.location.id } });
      await prisma.person.delete({ where: { id: fixture.person.id } });
      await prisma.department.delete({ where: { id: fixture.department.id } });
    }

    try {
      await suite.test(
        "an asset cannot have two active allocations",
        async () => {
          const fixture = await createFixture();
          try {
            const asset = await prisma.asset.create({
              data: {
                tag: `T-${randomUUID()}`,
                itemId: fixture.item.id,
              },
            });
            await prisma.allocation.create({
              data: { assetId: asset.id, personId: fixture.person.id },
            });

            await assert.rejects(
              prisma.allocation.create({
                data: {
                  assetId: asset.id,
                  departmentId: fixture.department.id,
                },
              }),
            );
          } finally {
            await cleanupFixture(fixture);
          }
        },
      );

      await suite.test(
        "an allocation must have exactly one holder",
        async () => {
          const fixture = await createFixture("QUANTITY");
          try {
            await assert.rejects(
              prisma.allocation.create({
                data: {
                  itemId: fixture.item.id,
                  personId: fixture.person.id,
                  departmentId: fixture.department.id,
                  quantity: 1,
                },
              }),
            );
          } finally {
            await cleanupFixture(fixture);
          }
        },
      );

      await suite.test("a deleted asset tag cannot be reused", async () => {
        const fixture = await createFixture();
        const tag = `T-${randomUUID()}`;
        try {
          const asset = await prisma.asset.create({
            data: { tag, itemId: fixture.item.id },
          });
          await prisma.asset.delete({ where: { id: asset.id } });

          await assert.rejects(
            prisma.asset.create({ data: { tag, itemId: fixture.item.id } }),
          );
        } finally {
          await cleanupFixture(fixture);
        }
      });

      await suite.test(
        "concurrent issues cannot drive a stock balance below zero",
        async () => {
          const fixture = await createFixture("QUANTITY");
          try {
            await recordStockMovement(prisma, {
              itemId: fixture.item.id,
              locationId: fixture.location.id,
              type: "OPENING",
              quantity: 5,
            });

            const results = await Promise.allSettled([
              recordStockMovement(prisma, {
                itemId: fixture.item.id,
                locationId: fixture.location.id,
                type: "ISSUE",
                quantity: -4,
              }),
              recordStockMovement(prisma, {
                itemId: fixture.item.id,
                locationId: fixture.location.id,
                type: "ISSUE",
                quantity: -4,
              }),
            ]);

            assert.equal(
              results.filter((result) => result.status === "fulfilled").length,
              1,
            );
            const failure = results.find(
              (result) => result.status === "rejected",
            );
            assert.equal(
              failure?.reason instanceof InsufficientStockError,
              true,
            );
            assert.equal(
              await getStockBalance(
                prisma,
                fixture.item.id,
                fixture.location.id,
              ),
              1,
            );

            await assert.rejects(
              prisma.stockMovement.create({
                data: {
                  itemId: fixture.item.id,
                  locationId: fixture.location.id,
                  type: "ISSUE",
                  quantity: -2,
                },
              }),
            );
            assert.equal(
              await getStockBalance(
                prisma,
                fixture.item.id,
                fixture.location.id,
              ),
              1,
            );
          } finally {
            await cleanupFixture(fixture);
          }
        },
      );
    } finally {
      await prisma.$disconnect();
    }
  },
);
