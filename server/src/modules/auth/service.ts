import argon2 from "argon2";
import { randomBytes } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";
import { hashSessionToken, SESSION_TTL_MS } from "./session.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;

export type PublicUser = {
  id: string;
  email: string;
  status: string;
  mustChangePassword: boolean;
  name: string;
  employeeCode: string;
  roles: Array<{ code: string; name: string }>;
};

const publicUserInclude = {
  person: true,
  roles: { include: { role: true } },
} as const;

export function toPublicUser(user: {
  id: string;
  email: string;
  status: string;
  mustChangePassword: boolean;
  person: { name: string; employeeCode: string };
  roles: Array<{ role: { code: string; name: string } }>;
}): PublicUser {
  return {
    id: user.id,
    email: user.email,
    status: user.status,
    mustChangePassword: user.mustChangePassword,
    name: user.person.name,
    employeeCode: user.person.employeeCode,
    roles: user.roles.map(({ role }) => ({ code: role.code, name: role.name })),
  };
}

function invalidCredentials(): HttpError {
  return new HttpError(
    401,
    "invalid_credentials",
    "Email or password is incorrect",
  );
}

function accountLocked(): HttpError {
  return new HttpError(
    423,
    "account_locked",
    "This account is locked after too many failed attempts. Try again in 15 minutes.",
  );
}

async function verifyPassword(passwordHash: string, password: string) {
  try {
    return await argon2.verify(passwordHash, password);
  } catch {
    return false;
  }
}

async function registerFailedAttempt(
  database: PrismaClient,
  userId: string,
): Promise<never> {
  const locked = await database.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT id FROM users WHERE id = ${userId}::uuid FOR UPDATE
    `;
    const current = await transaction.user.findUnique({
      where: { id: userId },
    });
    if (!current || current.status !== "ACTIVE") throw invalidCredentials();

    const now = new Date();
    if (current.lockedUntil && current.lockedUntil > now) throw accountLocked();

    const previousAttempts =
      current.lockedUntil && current.lockedUntil <= now
        ? 0
        : current.failedAttempts;
    const failedAttempts = previousAttempts + 1;
    const lockedUntil =
      failedAttempts >= MAX_FAILED_ATTEMPTS
        ? new Date(now.getTime() + LOCK_DURATION_MS)
        : null;

    await transaction.user.update({
      where: { id: current.id },
      data: { failedAttempts, lockedUntil },
    });
    await writeAuditEntry(transaction, {
      action: lockedUntil ? "auth.account_locked" : "auth.login_failed",
      entity: "user",
      entityId: current.id,
      after: {
        failedAttempts,
        lockedUntil: lockedUntil?.toISOString() ?? null,
      },
    });

    return lockedUntil !== null;
  });

  if (locked) throw accountLocked();
  throw invalidCredentials();
}

export async function login(
  database: PrismaClient,
  email: string,
  password: string,
) {
  const user = await database.user.findUnique({
    where: { email },
    include: publicUserInclude,
  });
  if (!user || user.status !== "ACTIVE") throw invalidCredentials();

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) throw accountLocked();

  const validPassword = await verifyPassword(user.passwordHash, password);
  if (!validPassword) return registerFailedAttempt(database, user.id);

  const token = randomBytes(32).toString("base64url");
  const csrfToken = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  const session = await database.$transaction(async (transaction) => {
    await transaction.$queryRaw`
      SELECT id FROM users WHERE id = ${user.id}::uuid FOR UPDATE
    `;
    const current = await transaction.user.findUnique({
      where: { id: user.id },
    });
    if (!current || current.status !== "ACTIVE") throw invalidCredentials();
    if (current.lockedUntil && current.lockedUntil > new Date()) {
      throw accountLocked();
    }

    await transaction.user.update({
      where: { id: current.id },
      data: { failedAttempts: 0, lockedUntil: null },
    });
    const created = await transaction.session.create({
      data: {
        userId: current.id,
        tokenHash: hashSessionToken(token),
        csrfToken,
        expiresAt,
      },
    });
    await writeAuditEntry(transaction, {
      actorId: current.id,
      action: "auth.login",
      entity: "user",
      entityId: current.id,
      after: { sessionId: created.id },
    });
    return created;
  });

  return { token, csrfToken, sessionId: session.id, user: toPublicUser(user) };
}

export async function changePassword(
  database: PrismaClient,
  input: {
    userId: string;
    sessionId: string;
    currentPassword: string;
    newPassword: string;
  },
) {
  const user = await database.user.findUnique({
    where: { id: input.userId },
    select: { id: true, passwordHash: true, mustChangePassword: true },
  });
  if (!user) throw invalidCredentials();

  const validPassword = await verifyPassword(
    user.passwordHash,
    input.currentPassword,
  );
  if (!validPassword) {
    throw new HttpError(
      400,
      "current_password_invalid",
      "Current password is incorrect",
      {
        currentPassword: "Current password is incorrect",
      },
    );
  }
  if (input.currentPassword === input.newPassword) {
    throw new HttpError(400, "password_unchanged", "Choose a new password", {
      newPassword: "Choose a password different from your current one",
    });
  }

  const passwordHash = await argon2.hash(input.newPassword, {
    type: argon2.argon2id,
  });
  const updated = await database.$transaction(async (transaction) => {
    const result = await transaction.user.update({
      where: { id: user.id },
      data: { passwordHash, mustChangePassword: false },
      include: publicUserInclude,
    });
    await transaction.session.deleteMany({
      where: { userId: user.id, id: { not: input.sessionId } },
    });
    await writeAuditEntry(transaction, {
      actorId: user.id,
      action: "auth.password_changed",
      entity: "user",
      entityId: user.id,
      before: { mustChangePassword: user.mustChangePassword },
      after: { mustChangePassword: false },
    });
    return result;
  });

  return toPublicUser(updated);
}

export async function logout(
  database: PrismaClient,
  userId: string,
  sessionId: string,
) {
  await database.$transaction(async (transaction) => {
    await transaction.session.deleteMany({ where: { id: sessionId, userId } });
    await writeAuditEntry(transaction, {
      actorId: userId,
      action: "auth.logout",
      entity: "user",
      entityId: userId,
      after: { sessionEnded: true },
    });
  });
}

export async function currentUser(database: PrismaClient, userId: string) {
  const user = await database.user.findUnique({
    where: { id: userId },
    include: publicUserInclude,
  });
  if (!user || user.status !== "ACTIVE") throw invalidCredentials();
  return toPublicUser(user);
}
