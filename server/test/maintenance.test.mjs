import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { PrismaClient } from "../dist/generated/prisma/client.js";

const db = new PrismaClient();

// Use simple test cases covering ticket status transitions

// Example: create and update ticket status

test("maintenance ticket lifecycle", async () => {
  const assetId = randomUUID();
  // Assume asset exists for now
  const ticket = await db.maintenanceTicket.create({
    data: {
      assetId,
      reportedById: randomUUID(),
      reportedDate: new Date(),
      issueDescription: "Routine check",
      status: "OPEN",
    },
  });

  const updated = await db.maintenanceTicket.update({
    where: { id: ticket.id },
    data: { status: "IN_PROGRESS" },
  });
  assert.equal(updated.status, "IN_PROGRESS");
});
