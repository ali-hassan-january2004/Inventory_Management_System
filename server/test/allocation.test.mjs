import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { createAllocation, recordAllocationLoss, approveAllocationLoss, returnAllocation, transferAllocation } from "../dist/modules/allocation/service.js";
import { registerAsset } from "../dist/modules/assets/service.js";
import { recordStockMovement } from "../dist/modules/stock/service.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test("Phase 6: asset uniqueness, serialized allocation, return, transfer and loss approvals", {
  skip: !databaseUrl && "Set IMS_TEST_DATABASE_URL to a disposable PostgreSQL database",
}, async () => {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  await db.$connect();
  const suffix = randomUUID();
  const role = await db.role.upsert({ where: { code: "IT" }, create: { code: "IT", name: "IT Admin" }, update: {} });
  const people = await Promise.all(["One", "Two", "Three"].map((name, i) => db.person.create({ data: { employeeCode: `P6-${suffix}-${i}`, name: `Phase 6 ${name}` } })));
  const users = await Promise.all(people.map((person, i) => db.user.create({ data: { personId: person.id, email: `p6-${suffix}-${i}@example.test`, passwordHash: "integration-test-hash" } })));
  const category = await db.category.create({ data: { name: `Phase6 ${suffix}`, code: `P6-${suffix}`, trackingType: "ASSET", ownerRoleId: role.id } });
  const assetItem = await db.item.create({ data: { name: `Asset ${suffix}`, categoryId: category.id } });
  const tagNumber = String(Number.parseInt(suffix.slice(0, 8), 16) % 100000).padStart(5, "0");
  const tag = `P6A-${tagNumber}`;
  try {
    const asset = await registerAsset(db, users[0].id, { itemId: assetItem.id, tag, serial: `SER-${suffix}` });
    await assert.rejects(registerAsset(db, users[0].id, { itemId: assetItem.id, tag, serial: `SER-OTHER-${suffix}` }));
    await assert.rejects(registerAsset(db, users[0].id, { itemId: assetItem.id, tag: `Q6A-${tagNumber}`, serial: `SER-${suffix}` }));

    const attempts = await Promise.allSettled([
      createAllocation(db, users[0].id, { assetId: asset.id, personId: people[0].id }),
      createAllocation(db, users[1].id, { assetId: asset.id, personId: people[1].id }),
    ]);
    assert.equal(attempts.filter((result) => result.status === "fulfilled").length, 1);
    const allocation = attempts.find((result) => result.status === "fulfilled").value;
    await transferAllocation(db, users[0].id, allocation.id, { toPersonId: people[2].id });
    await returnAllocation(db, users[0].id, allocation.id, { returnedQuantity: 1, condition: "Good" });
    assert.equal((await db.asset.findUnique({ where: { id: asset.id } })).status, "IN_STOCK");

    const next = await createAllocation(db, users[0].id, { assetId: asset.id, personId: people[0].id });
    await recordAllocationLoss(db, users[0].id, next.id, { notes: "Reported missing" });
    const firstApproval = await approveAllocationLoss(db, users[1].id, next.id, "DH");
    assert.equal(firstApproval.returnedAt, null);
    await approveAllocationLoss(db, users[2].id, next.id, "OPS");
    assert.equal((await db.asset.findUnique({ where: { id: asset.id } })).status, "LOST");
    assert.ok((await db.allocation.findUnique({ where: { id: next.id } })).returnedAt);

    const quantityCategory = await db.category.create({ data: { name: `Bulk ${suffix}`, code: `B6-${suffix}`, trackingType: "QUANTITY", ownerRoleId: role.id } });
    const bulkItem = await db.item.create({ data: { name: `Bulk ${suffix}`, categoryId: quantityCategory.id } });
    const location = await db.location.create({ data: { name: `Phase6 ${suffix}`, type: "STORE" } });
    await recordStockMovement(db, { itemId: bulkItem.id, locationId: location.id, type: "OPENING", quantity: 3, actorId: users[0].id });
    const bulkAttempts = await Promise.allSettled([
      createAllocation(db, users[0].id, { itemId: bulkItem.id, quantity: 2, personId: people[0].id }),
      createAllocation(db, users[1].id, { itemId: bulkItem.id, quantity: 2, personId: people[1].id }),
    ]);
    assert.equal(bulkAttempts.filter((result) => result.status === "fulfilled").length, 1);
  } finally {
    await db.$disconnect();
  }
});
