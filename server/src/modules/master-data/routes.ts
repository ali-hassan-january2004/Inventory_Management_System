import { Router, raw } from "express";
import {
  categorySchema,
  categoryUpdateSchema,
  departmentSchema,
  itemSchema,
  itemUpdateSchema,
  locationSchema,
  masterDataListQuerySchema,
  personSchema,
} from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf, requireRoles } from "../auth/session.js";
import { cloudinaryImageStorage, type ImageStorage } from "./imageStorage.js";
import {
  createCategory,
  createDepartment,
  createItem,
  createLocation,
  createPerson,
  listCategories,
  listDepartments,
  listItems,
  listLocations,
  listPeople,
  masterDataAccess,
  removeItemPhoto,
  replaceItemPhoto,
  rolesForCatalogue,
  updateCategory,
  updateDepartment,
  updateItem,
  updateLocation,
  updatePerson,
} from "./service.js";

function currentActor(req: { auth?: { userId: string; roles: string[] } }) {
  if (!req.auth)
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  return req.auth;
}

function recordId(value: string | string[] | undefined) {
  if (typeof value !== "string")
    throw new HttpError(400, "id_required", "Record id is required");
  return value;
}

export function createMasterDataRouter(
  database: PrismaClient,
  imageStorage: ImageStorage = cloudinaryImageStorage,
) {
  const router = Router();
  const authenticated = authenticate(database);
  const peopleRead = [
    authenticated,
    requireRoles(...masterDataAccess.viewPeople),
  ];
  const catalogueRead = [
    authenticated,
    requireRoles(...masterDataAccess.viewCatalogue),
  ];
  const locationsRead = [
    authenticated,
    requireRoles(...masterDataAccess.viewLocations),
  ];
  const peopleWrite = [authenticated, requireRoles("SA", "HR"), requireCsrf];
  const locationWrite = [
    authenticated,
    requireRoles("SA", "IT", "ST"),
    requireCsrf,
  ];
  const catalogueWrite = [
    authenticated,
    requireRoles("SA", "IT", "ST"),
    requireCsrf,
  ];

  router.get("/departments", ...peopleRead, async (req, res) => {
    res.json(
      await listDepartments(
        database,
        masterDataListQuerySchema.parse(req.query),
        currentActor(req),
      ),
    );
  });
  router.post("/departments", ...peopleWrite, async (req, res) => {
    res.status(201).json({
      department: await createDepartment(
        database,
        currentActor(req).userId,
        departmentSchema.parse(req.body),
      ),
    });
  });
  router.patch("/departments/:id", ...peopleWrite, async (req, res) => {
    const patch = departmentSchema
      .partial()
      .refine((value) => Object.keys(value).length > 0, {
        message: "Provide at least one field to update",
      })
      .parse(req.body);
    res.json({
      department: await updateDepartment(
        database,
        currentActor(req).userId,
        recordId(req.params.id),
        patch,
      ),
    });
  });

  router.get("/people", ...peopleRead, async (req, res) => {
    res.json(
      await listPeople(
        database,
        masterDataListQuerySchema.parse(req.query),
        currentActor(req),
      ),
    );
  });
  router.post("/people", ...peopleWrite, async (req, res) => {
    res.status(201).json({
      person: await createPerson(
        database,
        currentActor(req).userId,
        personSchema.parse(req.body),
      ),
    });
  });
  router.patch("/people/:id", ...peopleWrite, async (req, res) => {
    const patch = personSchema
      .partial()
      .refine((value) => Object.keys(value).length > 0, {
        message: "Provide at least one field to update",
      })
      .parse(req.body);
    res.json({
      person: await updatePerson(
        database,
        currentActor(req).userId,
        recordId(req.params.id),
        patch,
      ),
    });
  });

  router.get("/locations", ...locationsRead, async (req, res) => {
    res.json(
      await listLocations(database, masterDataListQuerySchema.parse(req.query)),
    );
  });
  router.post("/locations", ...locationWrite, async (req, res) => {
    res.status(201).json({
      location: await createLocation(
        database,
        currentActor(req).userId,
        locationSchema.parse(req.body),
      ),
    });
  });
  router.patch("/locations/:id", ...locationWrite, async (req, res) => {
    const patch = locationSchema
      .partial()
      .refine((value) => Object.keys(value).length > 0, {
        message: "Provide at least one field to update",
      })
      .parse(req.body);
    res.json({
      location: await updateLocation(
        database,
        currentActor(req).userId,
        recordId(req.params.id),
        patch,
      ),
    });
  });

  router.get("/categories/roles", ...catalogueRead, (_req, res) => {
    res.json({ items: rolesForCatalogue() });
  });
  router.get("/categories", ...catalogueRead, async (req, res) => {
    res.json(
      await listCategories(
        database,
        masterDataListQuerySchema.parse(req.query),
      ),
    );
  });
  router.post("/categories", ...catalogueWrite, async (req, res) => {
    const actor = currentActor(req);
    res.status(201).json({
      category: await createCategory(
        database,
        actor.userId,
        actor.roles,
        categorySchema.parse(req.body),
      ),
    });
  });
  router.patch("/categories/:id", ...catalogueWrite, async (req, res) => {
    const actor = currentActor(req);
    res.json({
      category: await updateCategory(
        database,
        actor.userId,
        actor.roles,
        recordId(req.params.id),
        categoryUpdateSchema.parse(req.body),
      ),
    });
  });

  router.get("/items", ...catalogueRead, async (req, res) => {
    res.json(
      await listItems(
        database,
        imageStorage,
        masterDataListQuerySchema.parse(req.query),
      ),
    );
  });
  router.post("/items", ...catalogueWrite, async (req, res) => {
    const actor = currentActor(req);
    res.status(201).json({
      item: await createItem(
        database,
        actor.userId,
        actor.roles,
        itemSchema.parse(req.body),
      ),
    });
  });
  router.patch("/items/:id", ...catalogueWrite, async (req, res) => {
    const actor = currentActor(req);
    res.json({
      item: await updateItem(
        database,
        actor.userId,
        actor.roles,
        recordId(req.params.id),
        itemUpdateSchema.parse(req.body),
      ),
    });
  });
  router.post(
    "/items/:id/photo",
    ...catalogueWrite,
    raw({ type: "*/*", limit: "5mb" }),
    async (req, res) => {
      if (!Buffer.isBuffer(req.body))
        throw new HttpError(400, "photo_required", "Choose a JPG or PNG photo");
      const actor = currentActor(req);
      const photoUrl = await replaceItemPhoto(
        database,
        actor.userId,
        actor.roles,
        imageStorage,
        recordId(req.params.id),
        req.get("content-type"),
        req.body,
      );
      res.json({ photoUrl });
    },
  );
  router.delete("/items/:id/photo", ...catalogueWrite, async (req, res) => {
    const actor = currentActor(req);
    await removeItemPhoto(
      database,
      actor.userId,
      actor.roles,
      imageStorage,
      recordId(req.params.id),
    );
    res.status(204).end();
  });

  return router;
}
