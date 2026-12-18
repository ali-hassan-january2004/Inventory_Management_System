import { randomBytes } from "node:crypto";
import argon2 from "argon2";
import {
  roleOptions,
  type createUserSchema,
  type updateUserSchema,
  type userListQuerySchema,
} from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";
import { toPublicUser } from "../auth/service.js";
import type { z } from "zod";

type CreateUserInput = z.infer<typeof createUserSchema>;
type UpdateUserInput = z.infer<typeof updateUserSchema>;
type UserListQuery = z.infer<typeof userListQuerySchema>;

const userInclude = {
  person: true,
  roles: { include: { role: true } },
} as const;

async function roleIdsFor(database: PrismaClient, codes: string[]) {
  const normalizedCodes = [...new Set([...codes, "EM"])];
  const roles = await database.role.findMany({
    where: { code: { in: normalizedCodes } },
    select: { id: true, code: true },
  });
  if (roles.length !== normalizedCodes.length) {
    throw new HttpError(
      400,
      "role_invalid",
      "One or more selected roles are unavailable",
    );
  }
  return roles;
}

export async function listUsers(database: PrismaClient, query: UserListQuery) {
  const search = query.search;
  const where = search
    ? {
        OR: [
          { email: { contains: search, mode: "insensitive" as const } },
          {
            person: {
              is: { name: { contains: search, mode: "insensitive" as const } },
            },
          },
          {
            person: {
              is: {
                employeeCode: {
                  contains: search,
                  mode: "insensitive" as const,
                },
              },
            },
          },
        ],
      }
    : {};

  const [users, total] = await Promise.all([
    database.user.findMany({
      where,
      include: userInclude,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    }),
    database.user.count({ where }),
  ]);

  return {
    items: users.map((user) => toPublicUser(user)),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function createUser(
  database: PrismaClient,
  actorId: string,
  input: CreateUserInput,
) {
  const roleRows = await roleIdsFor(database, input.roles);
  const passwordHash = await argon2.hash(input.temporaryPassword, {
    type: argon2.argon2id,
  });

  const created = await database.$transaction(async (transaction) => {
    const person = await transaction.person.create({
      data: {
        employeeCode: input.employeeCode,
        name: input.name,
        designation: input.designation || null,
        departmentId: input.departmentId || null,
      },
    });
    const user = await transaction.user.create({
      data: {
        personId: person.id,
        email: input.email,
        passwordHash,
        mustChangePassword: true,
        roles: {
          createMany: { data: roleRows.map(({ id }) => ({ roleId: id })) },
        },
      },
      include: userInclude,
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "person.created_with_user",
      entity: "person",
      entityId: person.id,
      after: {
        employeeCode: person.employeeCode,
        name: person.name,
        departmentId: person.departmentId,
      },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "user.created",
      entity: "user",
      entityId: user.id,
      after: {
        email: user.email,
        status: user.status,
        roles: roleRows.map(({ code }) => code),
        mustChangePassword: user.mustChangePassword,
      },
    });
    return user;
  });

  return toPublicUser(created);
}

export async function updateUser(
  database: PrismaClient,
  actorId: string,
  userId: string,
  input: UpdateUserInput,
) {
  const previous = await database.user.findUnique({
    where: { id: userId },
    include: userInclude,
  });
  if (!previous) throw new HttpError(404, "not_found", "User not found");

  const nextRoles = input.roles
    ? await roleIdsFor(database, input.roles)
    : undefined;
  const previousRoleCodes = previous.roles.map(({ role }) => role.code).sort();
  const nextRoleCodes = nextRoles?.map(({ code }) => code).sort();

  const updated = await database.$transaction(async (transaction) => {
    if (nextRoles) {
      await transaction.userRole.deleteMany({ where: { userId } });
      await transaction.userRole.createMany({
        data: nextRoles.map(({ id }) => ({ userId, roleId: id })),
      });
    }

    const user = await transaction.user.update({
      where: { id: userId },
      data: input.status === undefined ? {} : { status: input.status },
      include: userInclude,
    });

    if (input.status === "DISABLED") {
      await transaction.session.deleteMany({ where: { userId } });
    }

    if (input.status !== undefined && input.status !== previous.status) {
      await writeAuditEntry(transaction, {
        actorId,
        action: input.status === "DISABLED" ? "user.disabled" : "user.enabled",
        entity: "user",
        entityId: user.id,
        before: { status: previous.status },
        after: { status: user.status },
      });
    }
    if (
      nextRoleCodes &&
      JSON.stringify(previousRoleCodes) !== JSON.stringify(nextRoleCodes)
    ) {
      await writeAuditEntry(transaction, {
        actorId,
        action: "user.roles_changed",
        entity: "user",
        entityId: user.id,
        before: { roles: previousRoleCodes },
        after: { roles: nextRoleCodes },
      });
    }
    return user;
  });

  return toPublicUser(updated);
}

export async function resetUserPassword(
  database: PrismaClient,
  actorId: string,
  userId: string,
) {
  const previous = await database.user.findUnique({
    where: { id: userId },
    select: { id: true, mustChangePassword: true },
  });
  if (!previous) throw new HttpError(404, "not_found", "User not found");

  const temporaryPassword = randomBytes(18).toString("base64url");
  const passwordHash = await argon2.hash(temporaryPassword, {
    type: argon2.argon2id,
  });

  await database.$transaction(async (transaction) => {
    await transaction.user.update({
      where: { id: userId },
      data: {
        passwordHash,
        mustChangePassword: true,
        failedAttempts: 0,
        lockedUntil: null,
      },
    });
    await transaction.session.deleteMany({ where: { userId } });
    await writeAuditEntry(transaction, {
      actorId,
      action: "user.password_reset",
      entity: "user",
      entityId: userId,
      before: { mustChangePassword: previous.mustChangePassword },
      after: { mustChangePassword: true },
    });
  });

  return { temporaryPassword };
}

export function getRoleOptions() {
  return roleOptions;
}
