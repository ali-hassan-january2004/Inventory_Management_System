import { randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  roleOptions,
  type categorySchema,
  type departmentSchema,
  type itemSchema,
  type locationSchema,
  type masterDataListQuerySchema,
  type personSchema,
} from "@ims/shared";
import type { z } from "zod";
import { writeAuditEntry } from "../../lib/audit.js";
import { HttpError } from "../../lib/httpError.js";
import type { ImageStorage, StoredImage } from "./imageStorage.js";

type DepartmentInput = z.infer<typeof departmentSchema>;
type PersonInput = z.infer<typeof personSchema>;
type LocationInput = z.infer<typeof locationSchema>;
type CategoryInput = z.infer<typeof categorySchema>;
type ItemInput = z.infer<typeof itemSchema>;
type ListQuery = z.infer<typeof masterDataListQuerySchema>;

const viewPeopleRoles = ["SA", "HR", "IT", "ST", "DH", "FN", "MG", "AU"];
const viewCatalogueRoles = [
  "SA",
  "IT",
  "ST",
  "DH",
  "PR",
  "FN",
  "MG",
  "EM",
  "AU",
];
const viewLocationRoles = [
  "SA",
  "IT",
  "ST",
  "HR",
  "DH",
  "PR",
  "FN",
  "MG",
  "EM",
  "AU",
];
const broadPeopleReadRoles = ["SA", "HR", "IT", "ST", "FN", "MG", "AU"];

function canManageCategory(roles: string[], ownerRoleCode: string) {
  return roles.includes("SA") || roles.includes(ownerRoleCode);
}

function dateValue(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    Number.isNaN(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    throw new HttpError(400, "date_invalid", "Enter a valid calendar date");
  }
  return date;
}

function pageArgs(query: ListQuery) {
  return {
    skip: (query.page - 1) * query.limit,
    take: query.limit,
  };
}

function contains(search?: string) {
  return search
    ? { contains: search, mode: "insensitive" as const }
    : undefined;
}

async function userDepartmentId(database: PrismaClient, userId: string) {
  const user = await database.user.findUnique({
    where: { id: userId },
    select: { person: { select: { departmentId: true } } },
  });
  return user?.person.departmentId ?? null;
}

async function validateDepartmentHead(
  database: PrismaClient,
  departmentId: string | null | undefined,
  headPersonId: string | null | undefined,
) {
  if (!headPersonId) return;
  const head = await database.person.findUnique({
    where: { id: headPersonId },
    select: { id: true, departmentId: true, status: true },
  });
  if (!head || head.status !== "ACTIVE") {
    throw new HttpError(
      400,
      "department_head_invalid",
      "Select an active person as department head",
    );
  }
  if (!departmentId && head.departmentId) {
    throw new HttpError(
      400,
      "department_head_department_mismatch",
      "A new department head must be unassigned",
    );
  }
  if (departmentId && head.departmentId !== departmentId) {
    throw new HttpError(
      400,
      "department_head_department_mismatch",
      "The department head must belong to the department",
    );
  }
}

export async function listDepartments(
  database: PrismaClient,
  query: ListQuery,
  actor: { userId: string; roles: string[] },
) {
  const scopedDepartmentId = actor.roles.some((role) =>
    broadPeopleReadRoles.includes(role),
  )
    ? undefined
    : await userDepartmentId(database, actor.userId);
  if (
    !scopedDepartmentId &&
    !actor.roles.some((role) => broadPeopleReadRoles.includes(role))
  ) {
    return { items: [], page: query.page, limit: query.limit, total: 0 };
  }
  const where: Prisma.DepartmentWhereInput = {
    ...(scopedDepartmentId ? { id: scopedDepartmentId } : {}),
    ...(query.search ? { name: contains(query.search) } : {}),
  };
  const [items, total] = await Promise.all([
    database.department.findMany({
      where,
      include: {
        head: { select: { id: true, employeeCode: true, name: true } },
        _count: { select: { people: true, locations: true } },
      },
      orderBy: { name: "asc" },
      ...pageArgs(query),
    }),
    database.department.count({ where }),
  ]);
  return { items, page: query.page, limit: query.limit, total };
}

export async function createDepartment(
  database: PrismaClient,
  actorId: string,
  input: DepartmentInput,
) {
  await validateDepartmentHead(database, undefined, input.headPersonId);
  return database.$transaction(async (transaction) => {
    const created = await transaction.department.create({
      data: { name: input.name, headPersonId: input.headPersonId ?? null },
      include: {
        head: { select: { id: true, employeeCode: true, name: true } },
      },
    });
    if (input.headPersonId) {
      const head = await transaction.person.update({
        where: { id: input.headPersonId },
        data: { departmentId: created.id },
      });
      await writeAuditEntry(transaction, {
        actorId,
        action: "person.updated",
        entity: "person",
        entityId: head.id,
        before: { departmentId: null },
        after: { departmentId: created.id },
      });
    }
    await writeAuditEntry(transaction, {
      actorId,
      action: "department.created",
      entity: "department",
      entityId: created.id,
      after: { name: created.name, headPersonId: created.headPersonId },
    });
    return created;
  });
}

export async function updateDepartment(
  database: PrismaClient,
  actorId: string,
  departmentId: string,
  input: Partial<DepartmentInput>,
) {
  const previous = await database.department.findUnique({
    where: { id: departmentId },
  });
  if (!previous) throw new HttpError(404, "not_found", "Department not found");
  await validateDepartmentHead(
    database,
    departmentId,
    input.headPersonId === undefined
      ? previous.headPersonId
      : input.headPersonId,
  );
  return database.$transaction(async (transaction) => {
    const updated = await transaction.department.update({
      where: { id: departmentId },
      data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.headPersonId === undefined
          ? {}
          : { headPersonId: input.headPersonId }),
      },
      include: {
        head: { select: { id: true, employeeCode: true, name: true } },
      },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "department.updated",
      entity: "department",
      entityId: updated.id,
      before: { name: previous.name, headPersonId: previous.headPersonId },
      after: { name: updated.name, headPersonId: updated.headPersonId },
    });
    return updated;
  });
}

export async function listPeople(
  database: PrismaClient,
  query: ListQuery,
  actor: { userId: string; roles: string[] },
) {
  const isDepartmentOnly =
    actor.roles.includes("DH") &&
    !actor.roles.some((role) => broadPeopleReadRoles.includes(role));
  const departmentId = isDepartmentOnly
    ? await userDepartmentId(database, actor.userId)
    : undefined;
  if (isDepartmentOnly && !departmentId) {
    return { items: [], page: query.page, limit: query.limit, total: 0 };
  }
  const search = contains(query.search);
  const where: Prisma.PersonWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(departmentId ? { departmentId } : {}),
    ...(query.search
      ? {
          OR: [
            { employeeCode: search },
            { name: search },
            { designation: search },
            { department: { is: { name: search } } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    database.person.findMany({
      where,
      include: {
        department: { select: { id: true, name: true } },
        user: { select: { id: true, email: true, status: true } },
      },
      orderBy: [{ status: "asc" }, { name: "asc" }],
      ...pageArgs(query),
    }),
    database.person.count({ where }),
  ]);
  return { items, page: query.page, limit: query.limit, total };
}

export async function createPerson(
  database: PrismaClient,
  actorId: string,
  input: PersonInput,
) {
  const joinDate = dateValue(input.joinDate);
  const endDate = dateValue(input.endDate);
  if (joinDate && endDate && endDate < joinDate) {
    throw new HttpError(
      400,
      "date_range_invalid",
      "End date cannot be before joining date",
    );
  }
  if (input.departmentId) {
    const department = await database.department.findUnique({
      where: { id: input.departmentId },
    });
    if (!department)
      throw new HttpError(
        400,
        "department_invalid",
        "Select an existing department",
      );
  }
  return database.$transaction(async (transaction) => {
    const created = await transaction.person.create({
      data: {
        employeeCode: input.employeeCode,
        name: input.name,
        departmentId: input.departmentId ?? null,
        designation: input.designation ?? null,
        type: input.type,
        status: input.status,
        joinDate,
        endDate,
      },
      include: { department: { select: { id: true, name: true } } },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "person.created",
      entity: "person",
      entityId: created.id,
      after: {
        employeeCode: created.employeeCode,
        name: created.name,
        departmentId: created.departmentId,
        designation: created.designation,
        type: created.type,
        status: created.status,
        joinDate: created.joinDate?.toISOString().slice(0, 10) ?? null,
        endDate: created.endDate?.toISOString().slice(0, 10) ?? null,
      },
    });
    return created;
  });
}

export async function updatePerson(
  database: PrismaClient,
  actorId: string,
  personId: string,
  input: Partial<PersonInput>,
) {
  const previous = await database.person.findUnique({
    where: { id: personId },
  });
  if (!previous) throw new HttpError(404, "not_found", "Person not found");
  const nextDepartmentId =
    input.departmentId === undefined
      ? previous.departmentId
      : input.departmentId;
  if (
    input.departmentId !== undefined &&
    input.departmentId !== previous.departmentId
  ) {
    const headedCount = await database.department.count({
      where: { headPersonId: personId },
    });
    if (headedCount > 0) {
      throw new HttpError(
        409,
        "person_is_department_head",
        "Assign a new department head before moving this person",
      );
    }
  }
  if (nextDepartmentId) {
    const department = await database.department.findUnique({
      where: { id: nextDepartmentId },
    });
    if (!department)
      throw new HttpError(
        400,
        "department_invalid",
        "Select an existing department",
      );
  }
  if (input.status === "INACTIVE") {
    const headedCount = await database.department.count({
      where: { headPersonId: personId },
    });
    if (headedCount > 0) {
      throw new HttpError(
        409,
        "person_is_department_head",
        "Assign a new department head before deactivating this person",
      );
    }
  }
  const joinDate =
    input.joinDate === undefined
      ? previous.joinDate
      : dateValue(input.joinDate);
  const endDate =
    input.endDate === undefined ? previous.endDate : dateValue(input.endDate);
  if (joinDate && endDate && endDate < joinDate) {
    throw new HttpError(
      400,
      "date_range_invalid",
      "End date cannot be before joining date",
    );
  }
  return database.$transaction(async (transaction) => {
    const updated = await transaction.person.update({
      where: { id: personId },
      data: {
        ...(input.employeeCode === undefined
          ? {}
          : { employeeCode: input.employeeCode }),
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.departmentId === undefined
          ? {}
          : { departmentId: input.departmentId }),
        ...(input.designation === undefined
          ? {}
          : { designation: input.designation }),
        ...(input.type === undefined ? {} : { type: input.type }),
        ...(input.status === undefined ? {} : { status: input.status }),
        ...(input.joinDate === undefined ? {} : { joinDate }),
        ...(input.endDate === undefined ? {} : { endDate }),
      },
      include: { department: { select: { id: true, name: true } } },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "person.updated",
      entity: "person",
      entityId: updated.id,
      before: {
        employeeCode: previous.employeeCode,
        name: previous.name,
        departmentId: previous.departmentId,
        designation: previous.designation,
        type: previous.type,
        status: previous.status,
      },
      after: {
        employeeCode: updated.employeeCode,
        name: updated.name,
        departmentId: updated.departmentId,
        designation: updated.designation,
        type: updated.type,
        status: updated.status,
      },
    });
    return updated;
  });
}

export async function listLocations(database: PrismaClient, query: ListQuery) {
  const where: Prisma.LocationWhereInput = {
    ...(query.type ? { type: query.type } : {}),
    ...(query.search
      ? {
          OR: [
            { name: contains(query.search) },
            { department: { is: { name: contains(query.search) } } },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    database.location.findMany({
      where,
      include: {
        parent: { select: { id: true, name: true, type: true } },
        department: { select: { id: true, name: true } },
        _count: { select: { children: true, assets: true, movements: true } },
      },
      orderBy: [{ type: "asc" }, { name: "asc" }],
      ...pageArgs(query),
    }),
    database.location.count({ where }),
  ]);
  return { items, page: query.page, limit: query.limit, total };
}

async function validateLocationReferences(
  database: PrismaClient,
  input: LocationInput | Partial<LocationInput>,
  locationId?: string,
) {
  if (input.departmentId) {
    const department = await database.department.findUnique({
      where: { id: input.departmentId },
    });
    if (!department)
      throw new HttpError(
        400,
        "department_invalid",
        "Select an existing department",
      );
  }
  if (input.parentId === null || input.parentId === undefined) return;
  if (input.parentId === locationId)
    throw new HttpError(
      400,
      "location_parent_invalid",
      "A location cannot be its own parent",
    );
  const parent = await database.location.findUnique({
    where: { id: input.parentId },
  });
  if (!parent)
    throw new HttpError(
      400,
      "location_parent_invalid",
      "Select an existing parent location",
    );
  if (input.type === "FLOOR")
    throw new HttpError(
      400,
      "location_parent_invalid",
      "A floor cannot have a parent location",
    );
  if (input.type === "ROOM" && parent.type !== "FLOOR") {
    throw new HttpError(
      400,
      "location_parent_invalid",
      "A room must be inside a floor",
    );
  }
  if (
    input.type === "STORE" &&
    parent.type !== "FLOOR" &&
    parent.type !== "ROOM"
  ) {
    throw new HttpError(
      400,
      "location_parent_invalid",
      "A store must be inside a floor or room",
    );
  }
  let ancestorId = parent.parentId;
  while (ancestorId) {
    if (ancestorId === locationId)
      throw new HttpError(
        400,
        "location_cycle",
        "A location cannot be moved below one of its descendants",
      );
    const ancestor = await database.location.findUnique({
      where: { id: ancestorId },
      select: { parentId: true },
    });
    ancestorId = ancestor?.parentId ?? null;
  }
}

export async function createLocation(
  database: PrismaClient,
  actorId: string,
  input: LocationInput,
) {
  await validateLocationReferences(database, input);
  return database.$transaction(async (transaction) => {
    const created = await transaction.location.create({
      data: {
        name: input.name,
        type: input.type,
        parentId: input.parentId ?? null,
        departmentId: input.departmentId ?? null,
      },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "location.created",
      entity: "location",
      entityId: created.id,
      after: {
        name: created.name,
        type: created.type,
        parentId: created.parentId,
        departmentId: created.departmentId,
      },
    });
    return created;
  });
}

export async function updateLocation(
  database: PrismaClient,
  actorId: string,
  locationId: string,
  input: Partial<LocationInput>,
) {
  const previous = await database.location.findUnique({
    where: { id: locationId },
  });
  if (!previous) throw new HttpError(404, "not_found", "Location not found");
  const next = {
    name: input.name ?? previous.name,
    type: input.type ?? previous.type,
    parentId: input.parentId === undefined ? previous.parentId : input.parentId,
    departmentId:
      input.departmentId === undefined
        ? previous.departmentId
        : input.departmentId,
  };
  await validateLocationReferences(database, next, locationId);
  return database.$transaction(async (transaction) => {
    const updated = await transaction.location.update({
      where: { id: locationId },
      data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.type === undefined ? {} : { type: input.type }),
        ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
        ...(input.departmentId === undefined
          ? {}
          : { departmentId: input.departmentId }),
      },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "location.updated",
      entity: "location",
      entityId: updated.id,
      before: {
        name: previous.name,
        type: previous.type,
        parentId: previous.parentId,
        departmentId: previous.departmentId,
      },
      after: {
        name: updated.name,
        type: updated.type,
        parentId: updated.parentId,
        departmentId: updated.departmentId,
      },
    });
    return updated;
  });
}

const categoryInclude = {
  ownerRole: { select: { code: true, name: true } },
  _count: { select: { items: true } },
} as const;

export async function listCategories(database: PrismaClient, query: ListQuery) {
  const where: Prisma.CategoryWhereInput = {
    ...(query.active === undefined ? {} : { isActive: query.active }),
    ...(query.search
      ? {
          OR: [
            { name: contains(query.search) },
            { code: contains(query.search) },
          ],
        }
      : {}),
  };
  const [items, total] = await Promise.all([
    database.category.findMany({
      where,
      include: categoryInclude,
      orderBy: { name: "asc" },
      ...pageArgs(query),
    }),
    database.category.count({ where }),
  ]);
  return { items, page: query.page, limit: query.limit, total };
}

async function ownerRoleId(database: PrismaClient, code: "IT" | "ST") {
  const role = await database.role.findUnique({
    where: { code },
    select: { id: true },
  });
  if (!role)
    throw new HttpError(
      400,
      "owner_role_invalid",
      "The selected owner role is unavailable",
    );
  return role.id;
}

export async function createCategory(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  input: CategoryInput,
) {
  if (!canManageCategory(actorRoles, input.ownerRoleCode)) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage categories owned by your role",
    );
  }
  const ownerRole = await ownerRoleId(database, input.ownerRoleCode);
  return database.$transaction(async (transaction) => {
    const created = await transaction.category.create({
      data: {
        name: input.name,
        code: input.code,
        trackingType: input.trackingType,
        returnable: input.returnable,
        hasStorage: input.hasStorage,
        ownerRoleId: ownerRole,
        depreciationYears: input.depreciationYears ?? null,
        customFields: input.customFields as Prisma.InputJsonValue,
      },
      include: categoryInclude,
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "category.created",
      entity: "category",
      entityId: created.id,
      after: {
        name: created.name,
        code: created.code,
        trackingType: created.trackingType,
        ownerRoleCode: input.ownerRoleCode,
        customFields: input.customFields as Prisma.InputJsonValue,
      },
    });
    return created;
  });
}

export async function updateCategory(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  categoryId: string,
  input: Partial<CategoryInput> & { isActive?: boolean },
) {
  const previous = await database.category.findUnique({
    where: { id: categoryId },
    include: categoryInclude,
  });
  if (!previous) throw new HttpError(404, "not_found", "Category not found");
  const nextOwner =
    input.ownerRoleCode ?? (previous.ownerRole.code as "IT" | "ST");
  if (nextOwner !== "IT" && nextOwner !== "ST")
    throw new HttpError(
      400,
      "owner_role_invalid",
      "Category owner must be IT or Store",
    );
  if (
    !canManageCategory(actorRoles, previous.ownerRole.code) ||
    !canManageCategory(actorRoles, nextOwner)
  ) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage categories owned by your role",
    );
  }
  const nextOwnerId = input.ownerRoleCode
    ? await ownerRoleId(database, nextOwner)
    : previous.ownerRoleId;
  return database.$transaction(async (transaction) => {
    const updated = await transaction.category.update({
      where: { id: categoryId },
      data: {
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.code === undefined ? {} : { code: input.code }),
        ...(input.trackingType === undefined
          ? {}
          : { trackingType: input.trackingType }),
        ...(input.returnable === undefined
          ? {}
          : { returnable: input.returnable }),
        ...(input.hasStorage === undefined
          ? {}
          : { hasStorage: input.hasStorage }),
        ...(input.ownerRoleCode === undefined
          ? {}
          : { ownerRoleId: nextOwnerId }),
        ...(input.depreciationYears === undefined
          ? {}
          : { depreciationYears: input.depreciationYears }),
        ...(input.customFields === undefined
          ? {}
          : { customFields: input.customFields as Prisma.InputJsonValue }),
        ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      },
      include: categoryInclude,
    });
    await writeAuditEntry(transaction, {
      actorId,
      action:
        input.isActive === false
          ? "category.deactivated"
          : input.isActive === true
            ? "category.activated"
            : "category.updated",
      entity: "category",
      entityId: updated.id,
      before: {
        name: previous.name,
        code: previous.code,
        trackingType: previous.trackingType,
        returnable: previous.returnable,
        ownerRoleCode: previous.ownerRole.code,
        depreciationYears: previous.depreciationYears,
        customFields: previous.customFields as Prisma.InputJsonValue,
        isActive: previous.isActive,
      },
      after: {
        name: updated.name,
        code: updated.code,
        trackingType: updated.trackingType,
        returnable: updated.returnable,
        ownerRoleCode: updated.ownerRole.code,
        depreciationYears: updated.depreciationYears,
        customFields: updated.customFields as Prisma.InputJsonValue,
        isActive: updated.isActive,
      },
    });
    return updated;
  });
}

const itemInclude = {
  category: { include: { ownerRole: { select: { code: true, name: true } } } },
  _count: { select: { assets: true, movements: true, allocations: true } },
} as const;

function itemWhere(query: ListQuery): Prisma.ItemWhereInput {
  return {
    ...(query.active === undefined ? {} : { isActive: query.active }),
    ...(query.categoryId ? { categoryId: query.categoryId } : {}),
    ...(query.search
      ? {
          OR: [
            { name: contains(query.search) },
            { brand: contains(query.search) },
            { model: contains(query.search) },
            { category: { is: { name: contains(query.search) } } },
          ],
        }
      : {}),
  };
}

async function withPhotoUrl<
  T extends { photoPublicId: string | null; photoFormat: string | null },
>(item: T, imageStorage: ImageStorage) {
  const photoUrl =
    item.photoPublicId && item.photoFormat
      ? imageStorage.signedUrl({
          publicId: item.photoPublicId,
          format: item.photoFormat,
        })
      : null;
  return { ...item, photoUrl };
}

export async function listItems(
  database: PrismaClient,
  imageStorage: ImageStorage,
  query: ListQuery,
) {
  const where = itemWhere(query);
  const [items, total] = await Promise.all([
    database.item.findMany({
      where,
      include: itemInclude,
      orderBy: { name: "asc" },
      ...pageArgs(query),
    }),
    database.item.count({ where }),
  ]);
  return {
    items: await Promise.all(
      items.map((item) => withPhotoUrl(item, imageStorage)),
    ),
    page: query.page,
    limit: query.limit,
    total,
  };
}

export async function createItem(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  input: ItemInput,
) {
  const category = await database.category.findUnique({
    where: { id: input.categoryId },
    include: { ownerRole: true },
  });
  if (!category || !category.isActive)
    throw new HttpError(400, "category_invalid", "Select an active category");
  if (!canManageCategory(actorRoles, category.ownerRole.code)) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage items for categories owned by your role",
    );
  }
  return database.$transaction(async (transaction) => {
    const created = await transaction.item.create({
      data: {
        categoryId: input.categoryId,
        name: input.name,
        brand: input.brand ?? null,
        model: input.model ?? null,
        unit: input.unit,
        reorderLevel: input.reorderLevel,
      },
      include: itemInclude,
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "item.created",
      entity: "item",
      entityId: created.id,
      after: {
        categoryId: created.categoryId,
        name: created.name,
        brand: created.brand,
        model: created.model,
        unit: created.unit,
        reorderLevel: created.reorderLevel,
      },
    });
    return created;
  });
}

export async function updateItem(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  itemId: string,
  input: Partial<ItemInput> & { isActive?: boolean },
) {
  const previous = await database.item.findUnique({
    where: { id: itemId },
    include: itemInclude,
  });
  if (!previous) throw new HttpError(404, "not_found", "Item not found");
  const category = input.categoryId
    ? await database.category.findUnique({
        where: { id: input.categoryId },
        include: { ownerRole: true },
      })
    : previous.category;
  if (!category || (input.categoryId && !category.isActive)) {
    throw new HttpError(400, "category_invalid", "Select an active category");
  }
  if (input.isActive === true && !category.isActive) {
    throw new HttpError(
      409,
      "category_inactive",
      "Reactivate the category before activating its items",
    );
  }
  if (
    !canManageCategory(actorRoles, previous.category.ownerRole.code) ||
    !canManageCategory(actorRoles, category.ownerRole.code)
  ) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage items for categories owned by your role",
    );
  }
  return database.$transaction(async (transaction) => {
    const updated = await transaction.item.update({
      where: { id: itemId },
      data: {
        ...(input.categoryId === undefined
          ? {}
          : { categoryId: input.categoryId }),
        ...(input.name === undefined ? {} : { name: input.name }),
        ...(input.brand === undefined ? {} : { brand: input.brand }),
        ...(input.model === undefined ? {} : { model: input.model }),
        ...(input.unit === undefined ? {} : { unit: input.unit }),
        ...(input.reorderLevel === undefined
          ? {}
          : { reorderLevel: input.reorderLevel }),
        ...(input.isActive === undefined ? {} : { isActive: input.isActive }),
      },
      include: itemInclude,
    });
    await writeAuditEntry(transaction, {
      actorId,
      action:
        input.isActive === false
          ? "item.deactivated"
          : input.isActive === true
            ? "item.activated"
            : "item.updated",
      entity: "item",
      entityId: updated.id,
      before: {
        categoryId: previous.categoryId,
        name: previous.name,
        brand: previous.brand,
        model: previous.model,
        unit: previous.unit,
        reorderLevel: previous.reorderLevel,
        isActive: previous.isActive,
      },
      after: {
        categoryId: updated.categoryId,
        name: updated.name,
        brand: updated.brand,
        model: updated.model,
        unit: updated.unit,
        reorderLevel: updated.reorderLevel,
        isActive: updated.isActive,
      },
    });
    return updated;
  });
}

function imageFormatFromBuffer(contentType: string | undefined, bytes: Buffer) {
  if (bytes.length === 0 || bytes.length > 5 * 1024 * 1024) {
    throw new HttpError(
      400,
      "photo_size_invalid",
      "Photo must be no larger than 5 MB",
    );
  }
  if (
    contentType === "image/jpeg" &&
    bytes[0] === 0xff &&
    bytes[1] === 0xd8 &&
    bytes[2] === 0xff
  )
    return "jpg";
  if (
    contentType === "image/png" &&
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return "png";
  throw new HttpError(
    400,
    "photo_type_invalid",
    "Upload a valid JPG or PNG image",
  );
}

export async function replaceItemPhoto(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  imageStorage: ImageStorage,
  itemId: string,
  contentType: string | undefined,
  bytes: Buffer,
) {
  const previous = await database.item.findUnique({
    where: { id: itemId },
    include: { category: { include: { ownerRole: true } } },
  });
  if (!previous) throw new HttpError(404, "not_found", "Item not found");
  if (!previous.isActive || !previous.category.isActive) {
    throw new HttpError(
      409,
      "item_inactive",
      "Reactivate the item and category before changing its photo",
    );
  }
  if (!canManageCategory(actorRoles, previous.category.ownerRole.code)) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage photos for categories owned by your role",
    );
  }
  const format = imageFormatFromBuffer(contentType, bytes);
  const uploaded = await imageStorage.upload(bytes, format, randomUUID());
  try {
    await database.$transaction(async (transaction) => {
      await transaction.item.update({
        where: { id: itemId },
        data: {
          photoPublicId: uploaded.publicId,
          photoFormat: uploaded.format,
        },
      });
      await writeAuditEntry(transaction, {
        actorId,
        action: "item.photo_updated",
        entity: "item",
        entityId: itemId,
        before: { photo: previous.photoPublicId ? "present" : null },
        after: { photo: "present", format: uploaded.format },
      });
    });
  } catch (error) {
    await imageStorage.remove(uploaded).catch(() => undefined);
    throw error;
  }
  if (previous.photoPublicId && previous.photoFormat) {
    await imageStorage
      .remove({
        publicId: previous.photoPublicId,
        format: previous.photoFormat,
      })
      .catch(() => undefined);
  }
  return imageStorage.signedUrl(uploaded);
}

export async function removeItemPhoto(
  database: PrismaClient,
  actorId: string,
  actorRoles: string[],
  imageStorage: ImageStorage,
  itemId: string,
) {
  const previous = await database.item.findUnique({
    where: { id: itemId },
    include: { category: { include: { ownerRole: true } } },
  });
  if (!previous) throw new HttpError(404, "not_found", "Item not found");
  if (!canManageCategory(actorRoles, previous.category.ownerRole.code)) {
    throw new HttpError(
      403,
      "forbidden",
      "You can only manage photos for categories owned by your role",
    );
  }
  if (!previous.photoPublicId || !previous.photoFormat) return;
  const oldImage: StoredImage = {
    publicId: previous.photoPublicId,
    format: previous.photoFormat,
  };
  await database.$transaction(async (transaction) => {
    await transaction.item.update({
      where: { id: itemId },
      data: { photoPublicId: null, photoFormat: null },
    });
    await writeAuditEntry(transaction, {
      actorId,
      action: "item.photo_removed",
      entity: "item",
      entityId: itemId,
      before: { photo: "present", format: oldImage.format },
      after: { photo: null },
    });
  });
  await imageStorage.remove(oldImage).catch(() => undefined);
}

export function rolesForCatalogue() {
  return roleOptions.filter(({ code }) => code === "IT" || code === "ST");
}

export const masterDataAccess = {
  viewPeople: viewPeopleRoles,
  viewCatalogue: viewCatalogueRoles,
  viewLocations: viewLocationRoles,
};
