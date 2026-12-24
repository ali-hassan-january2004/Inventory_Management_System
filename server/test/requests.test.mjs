import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { registerAsset } from "../dist/modules/assets/service.js";
import {
  listNotifications,
  markAllNotificationsRead,
} from "../dist/modules/notifications/service.js";
import {
  approveRequest,
  canTransitionRequestStatus,
  cancelRequest,
  convertToPurchaseRequest,
  createRequest,
  determineInitialApproverRole,
  fulfilRequest,
  rejectRequest,
} from "../dist/modules/requests/service.js";

test("Requests: routing rules per REQ-02, REQ-05, AC-06", () => {
  assert.equal(determineInitialApproverRole(["EM"], false, true), "DH");
  assert.equal(determineInitialApproverRole(["DH"], false, true), "MG");
  assert.equal(determineInitialApproverRole(["EM"], true, true), "MG");
  assert.equal(determineInitialApproverRole(["EM"], false, false), "MG");
});

test("Requests: status transitions per SRS 8.2", () => {
  assert.equal(canTransitionRequestStatus("SUBMITTED", "APPROVED"), true);
  assert.equal(canTransitionRequestStatus("SUBMITTED", "REJECTED"), true);
  assert.equal(canTransitionRequestStatus("SUBMITTED", "CANCELLED"), true);
  assert.equal(canTransitionRequestStatus("APPROVED", "FULFILLED"), true);
  assert.equal(
    canTransitionRequestStatus("APPROVED", "AWAITING_PURCHASE"),
    true,
  );
  assert.equal(
    canTransitionRequestStatus("AWAITING_PURCHASE", "APPROVED"),
    true,
  );
  assert.equal(canTransitionRequestStatus("SUBMITTED", "FULFILLED"), false);
  assert.equal(canTransitionRequestStatus("REJECTED", "APPROVED"), false);
  assert.equal(canTransitionRequestStatus("FULFILLED", "CANCELLED"), false);
});

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;
test(
  "Phase 8 requests & notifications: self-approval blocked, DH->MG routing, fulfilment, purchase conversion",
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
    const mgRole = await db.role.upsert({
      where: { code: "MG" },
      create: { code: "MG", name: "Management" },
      update: {},
    });
    const dhRole = await db.role.upsert({
      where: { code: "DH" },
      create: { code: "DH", name: "Department Head" },
      update: {},
    });

    const dept = await db.department.create({
      data: { name: `ReqDept-${suffix}` },
    });
    const dhPerson = await db.person.create({
      data: {
        employeeCode: `REQ-DH-${suffix}`,
        name: "Dept Head",
        departmentId: dept.id,
      },
    });
    await db.department.update({
      where: { id: dept.id },
      data: { headPersonId: dhPerson.id },
    });
    const mgPerson = await db.person.create({
      data: {
        employeeCode: `REQ-MG-${suffix}`,
        name: "Manager",
        departmentId: dept.id,
      },
    });
    const emPerson = await db.person.create({
      data: {
        employeeCode: `REQ-EM-${suffix}`,
        name: "Employee",
        departmentId: dept.id,
      },
    });
    const itPerson = await db.person.create({
      data: {
        employeeCode: `REQ-IT-${suffix}`,
        name: "IT Officer",
        departmentId: dept.id,
      },
    });

    const [dhUser, mgUser, emUser, itUser] = await Promise.all([
      db.user.create({
        data: {
          personId: dhPerson.id,
          email: `req-dh-${suffix}@example.test`,
          passwordHash: "hash",
        },
      }),
      db.user.create({
        data: {
          personId: mgPerson.id,
          email: `req-mg-${suffix}@example.test`,
          passwordHash: "hash",
        },
      }),
      db.user.create({
        data: {
          personId: emPerson.id,
          email: `req-em-${suffix}@example.test`,
          passwordHash: "hash",
        },
      }),
      db.user.create({
        data: {
          personId: itPerson.id,
          email: `req-it-${suffix}@example.test`,
          passwordHash: "hash",
        },
      }),
    ]);

    await db.userRole.createMany({
      data: [
        { userId: dhUser.id, roleId: dhRole.id },
        { userId: mgUser.id, roleId: mgRole.id },
        { userId: itUser.id, roleId: itRole.id },
      ],
    });

    const cat = await db.category.create({
      data: {
        name: `ReqCat-${suffix}`,
        code: `RC${suffix.slice(0, 4).toUpperCase()}`,
        trackingType: "ASSET",
        ownerRoleId: itRole.id,
      },
    });
    const item = await db.item.create({
      data: { name: `ReqLaptop-${suffix}`, categoryId: cat.id },
    });
    const tagNum = String(
      (Number.parseInt(suffix.slice(0, 6), 16) % 80000) + 10000,
    );
    await registerAsset(db, itUser.id, {
      itemId: item.id,
      tag: `REQ-${tagNum}`,
    });

    try {
      // AC-06: DH's own request routes to MG and DH cannot approve it
      const dhReq = await createRequest(
        db,
        { userId: dhUser.id, roles: ["DH", "EM"] },
        {
          reason: "Need replacement laptop",
          lines: [{ itemId: item.id, quantity: 1 }],
        },
      );
      assert.equal(dhReq.assignedApproverRole, "MG");
      await assert.rejects(
        approveRequest(
          db,
          { userId: dhUser.id, roles: ["DH", "EM"] },
          dhReq.id,
        ),
      );

      // MG receives notification & approves
      const mgNotifs = await listNotifications(db, mgUser.id, {
        page: 1,
        limit: 20,
        unreadOnly: true,
      });
      assert.ok(mgNotifs.unreadCount >= 1);

      await approveRequest(db, { userId: mgUser.id, roles: ["MG"] }, dhReq.id);
      await fulfilRequest(
        db,
        { userId: itUser.id, roles: ["IT"] },
        dhReq.id,
        {},
      );

      const done = await db.request.findUniqueOrThrow({
        where: { id: dhReq.id },
      });
      assert.equal(done.status, "FULFILLED");

      // Employee request: unavailable stock can convert to purchase request
      const emReq = await createRequest(
        db,
        { userId: emUser.id, roles: ["EM"] },
        {
          reason: "Need second laptop",
          lines: [{ itemId: item.id, quantity: 1 }],
        },
      );
      assert.equal(emReq.assignedApproverRole, "DH");
      await approveRequest(db, { userId: dhUser.id, roles: ["DH"] }, emReq.id);
      const prq = await convertToPurchaseRequest(
        db,
        { userId: itUser.id, roles: ["IT"] },
        emReq.id,
      );
      assert.equal(prq.type, "PURCHASE");

      // Rejection & cancellation
      const rejReq = await createRequest(
        db,
        { userId: emUser.id, roles: ["EM"] },
        { reason: "Test reject", lines: [{ itemId: item.id, quantity: 1 }] },
      );
      await rejectRequest(
        db,
        { userId: dhUser.id, roles: ["DH"] },
        rejReq.id,
        "Out of budget",
      );

      const canReq = await createRequest(
        db,
        { userId: emUser.id, roles: ["EM"] },
        { reason: "Test cancel", lines: [{ itemId: item.id, quantity: 1 }] },
      );
      await cancelRequest(db, { userId: emUser.id, roles: ["EM"] }, canReq.id);

      const cleared = await markAllNotificationsRead(db, mgUser.id);
      assert.ok(cleared.updatedCount >= 0);
    } finally {
      await db.$disconnect();
    }
  },
);
