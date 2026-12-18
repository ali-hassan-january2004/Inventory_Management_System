import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import process from "node:process";
import { test } from "node:test";
import argon2 from "argon2";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../dist/generated/prisma/client.js";
import { createApp } from "../dist/app.js";

const databaseUrl = process.env.IMS_TEST_DATABASE_URL;

test(
  "authentication, authorization, session revocation, and audit controls",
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
    const server = createApp(database).listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const address = server.address();
    const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;
    const suffix = randomUUID();
    const password = "Initial-Password-42";
    const roleCodes = ["SA", "EM", "AU"];
    const roles = await Promise.all(
      roleCodes.map((code) =>
        database.role.upsert({
          where: { code },
          create: {
            code,
            name: { SA: "Super Admin", EM: "Employee", AU: "Auditor" }[code],
          },
          update: {},
        }),
      ),
    );
    const adminPerson = await database.person.create({
      data: { employeeCode: `A-${suffix}`, name: "Test Admin" },
    });
    const admin = await database.user.create({
      data: {
        personId: adminPerson.id,
        email: `admin-${suffix}@example.test`,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        mustChangePassword: false,
        roles: {
          create: { roleId: roles.find((role) => role.code === "SA").id },
        },
      },
    });
    const employeePerson = await database.person.create({
      data: { employeeCode: `E-${suffix}`, name: "Test Employee" },
    });
    const employee = await database.user.create({
      data: {
        personId: employeePerson.id,
        email: `employee-${suffix}@example.test`,
        passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
        mustChangePassword: true,
        roles: {
          create: { roleId: roles.find((role) => role.code === "EM").id },
        },
      },
    });

    async function call(
      path,
      { method = "GET", body, cookie, csrf, origin } = {},
    ) {
      const headers = {};
      if (body !== undefined) headers["content-type"] = "application/json";
      if (cookie) headers.cookie = cookie;
      if (csrf) headers["x-csrf-token"] = csrf;
      if (origin) headers.origin = origin;
      const response = await globalThis.fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const data = response.status === 204 ? undefined : await response.json();
      return { data, response };
    }

    async function login(email, pass = password) {
      const result = await call("/auth/login", {
        method: "POST",
        body: { email, password: pass },
        origin: "http://localhost:5173",
      });
      return {
        ...result,
        cookie: result.response.headers.get("set-cookie")?.split(";")[0],
      };
    }

    try {
      await suite.test(
        "login sets a secure cookie and password change is forced",
        async () => {
          const signedIn = await login(employee.email);
          assert.equal(signedIn.response.status, 200);
          const cookie = signedIn.cookie;
          assert.match(signedIn.response.headers.get("set-cookie"), /HttpOnly/);
          assert.match(signedIn.response.headers.get("set-cookie"), /Secure/);
          assert.match(
            signedIn.response.headers.get("set-cookie"),
            /SameSite=Lax/,
          );
          assert.equal(signedIn.data.user.mustChangePassword, true);

          const blocked = await call("/users", { cookie });
          assert.equal(blocked.response.status, 403);
          const profile = await call("/auth/me", { cookie });
          assert.equal(profile.response.status, 200);
          assert.equal(profile.data.user.mustChangePassword, true);

          const missingCsrf = await call("/auth/change-password", {
            method: "POST",
            cookie,
            body: {
              currentPassword: password,
              newPassword: "Changed-password-55",
            },
          });
          assert.equal(missingCsrf.response.status, 403);
          const changed = await call("/auth/change-password", {
            method: "POST",
            cookie,
            csrf: signedIn.data.csrfToken,
            origin: "http://localhost:5173",
            body: {
              currentPassword: password,
              newPassword: "Changed-password-55",
            },
          });
          assert.equal(changed.response.status, 200);
          assert.equal(changed.data.user.mustChangePassword, false);

          const loggedOut = await call("/auth/logout", {
            method: "POST",
            cookie,
            csrf: signedIn.data.csrfToken,
            origin: "http://localhost:5173",
          });
          assert.equal(loggedOut.response.status, 204);
          assert.equal(
            (await call("/auth/me", { cookie })).response.status,
            401,
          );
        },
      );

      await suite.test(
        "employee access is denied and disabling an account revokes its session",
        async () => {
          const adminLogin = await login(admin.email);
          assert.equal(adminLogin.response.status, 200);
          const firstSession = await login(
            employee.email,
            "Changed-password-55",
          );
          const reset = await call(`/users/${employee.id}/reset-password`, {
            method: "POST",
            cookie: adminLogin.cookie,
            csrf: adminLogin.data.csrfToken,
            origin: "http://localhost:5173",
            body: {},
          });
          assert.equal(reset.response.status, 200);
          assert.equal(
            (await call("/auth/me", { cookie: firstSession.cookie })).response
              .status,
            401,
          );

          const temporaryLogin = await login(
            employee.email,
            reset.data.temporaryPassword,
          );
          assert.equal(temporaryLogin.response.status, 200);
          assert.equal(temporaryLogin.data.user.mustChangePassword, true);
          const resetPasswordChange = await call("/auth/change-password", {
            method: "POST",
            cookie: temporaryLogin.cookie,
            csrf: temporaryLogin.data.csrfToken,
            origin: "http://localhost:5173",
            body: {
              currentPassword: reset.data.temporaryPassword,
              newPassword: "Final-password-64",
            },
          });
          assert.equal(resetPasswordChange.response.status, 200);

          const employeeLogin = await login(
            employee.email,
            "Final-password-64",
          );
          assert.equal(employeeLogin.response.status, 200);

          const forbidden = await call("/users", {
            cookie: employeeLogin.cookie,
          });
          assert.equal(forbidden.response.status, 403);

          const disabled = await call(`/users/${employee.id}`, {
            method: "PATCH",
            cookie: adminLogin.cookie,
            csrf: adminLogin.data.csrfToken,
            origin: "http://localhost:5173",
            body: { status: "DISABLED" },
          });
          assert.equal(disabled.response.status, 200);
          const revoked = await call("/auth/me", {
            cookie: employeeLogin.cookie,
          });
          assert.equal(revoked.response.status, 401);

          await database.session.updateMany({
            where: { userId: admin.id },
            data: { lastSeenAt: new Date(Date.now() - 9 * 60 * 60 * 1000) },
          });
          const inactive = await call("/auth/me", {
            cookie: adminLogin.cookie,
          });
          assert.equal(inactive.response.status, 401);
        },
      );

      await suite.test(
        "five invalid passwords lock the account for 15 minutes",
        async () => {
          const person = await database.person.create({
            data: { employeeCode: `L-${suffix}`, name: "Locked Account" },
          });
          const lockedUser = await database.user.create({
            data: {
              personId: person.id,
              email: `locked-${suffix}@example.test`,
              passwordHash: await argon2.hash(password, {
                type: argon2.argon2id,
              }),
              mustChangePassword: false,
              roles: {
                create: { roleId: roles.find((role) => role.code === "EM").id },
              },
            },
          });
          for (let attempt = 1; attempt <= 4; attempt += 1) {
            const failed = await login(lockedUser.email, "incorrect-password");
            assert.equal(failed.response.status, 401);
          }
          const fifth = await login(lockedUser.email, "incorrect-password");
          assert.equal(fifth.response.status, 423);
          const correct = await login(lockedUser.email);
          assert.equal(correct.response.status, 423);
          const state = await database.user.findUnique({
            where: { id: lockedUser.id },
          });
          assert.equal(state.failedAttempts, 5);
          assert.ok(state.lockedUntil > new Date());
        },
      );

      await suite.test(
        "audit records are readable by admins and immutable in PostgreSQL",
        async () => {
          const adminLogin = await login(admin.email);
          const listed = await call("/audit", { cookie: adminLogin.cookie });
          assert.equal(listed.response.status, 200);
          assert.ok(listed.data.total > 0);

          const auditorPerson = await database.person.create({
            data: { employeeCode: `U-${suffix}`, name: "Test Auditor" },
          });
          const auditor = await database.user.create({
            data: {
              personId: auditorPerson.id,
              email: `auditor-${suffix}@example.test`,
              passwordHash: await argon2.hash(password, {
                type: argon2.argon2id,
              }),
              mustChangePassword: false,
              roles: {
                create: { roleId: roles.find((role) => role.code === "AU").id },
              },
            },
          });
          const auditorLogin = await login(auditor.email);
          assert.equal(auditorLogin.response.status, 200);
          assert.equal(
            (await call("/audit", { cookie: auditorLogin.cookie })).response
              .status,
            200,
          );
          assert.equal(
            (await call("/users", { cookie: auditorLogin.cookie })).response
              .status,
            403,
          );

          const audit = await database.auditLog.findFirst({
            where: { actorId: admin.id },
          });
          assert.ok(audit);
          await assert.rejects(
            database.auditLog.update({
              where: { id: audit.id },
              data: { action: "changed" },
            }),
          );
          await assert.rejects(
            database.auditLog.delete({ where: { id: audit.id } }),
          );
        },
      );

      await suite.test(
        "login rejects a foreign origin and rate limits repeated attempts",
        async () => {
          const crossOrigin = await call("/auth/login", {
            method: "POST",
            body: { email: `admin-${suffix}@example.test`, password },
            origin: "https://attacker.example",
          });
          assert.equal(crossOrigin.response.status, 403);

          for (let attempt = 0; attempt < 7; attempt += 1) {
            const denied = await call("/auth/login", {
              method: "POST",
              body: { email: `missing-${attempt}@example.test`, password },
              origin: "http://localhost:5173",
            });
            assert.equal(denied.response.status, 401);
          }
          const limited = await call("/auth/login", {
            method: "POST",
            body: { email: `admin-${suffix}@example.test`, password },
            origin: "http://localhost:5173",
          });
          assert.equal(limited.response.status, 429);
          assert.ok(Number(limited.response.headers.get("retry-after")) > 0);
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
