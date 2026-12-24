import { importTypeSchema, type ImportType } from "@ims/shared";
import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from "express";
import multer from "multer";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { authenticate, requireCsrf } from "../auth/session.js";
import {
  generateImportTemplate,
  getImportTemplateMeta,
  importFromExcel,
} from "./service.js";

const IMPORT_ROLE_MAP: Record<ImportType, string[]> = {
  people: ["SA", "HR"],
  items: ["SA", "IT", "ST"],
  assets: ["SA", "IT", "ST"],
  opening_stock: ["SA", "IT", "ST"],
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

function parseImportType(raw: unknown): ImportType {
  const result = importTypeSchema.safeParse(raw);
  if (!result.success) {
    throw new HttpError(
      400,
      "invalid_import_type",
      "Import type must be people, items, assets, or opening_stock",
    );
  }
  return result.data;
}

function requireImportPermission(req: Request, type: ImportType) {
  if (!req.auth) {
    throw new HttpError(401, "unauthenticated", "Sign in to continue");
  }
  const allowed = IMPORT_ROLE_MAP[type];
  if (!allowed.some((role) => req.auth?.roles.includes(role))) {
    throw new HttpError(403, "forbidden", "You do not have permission");
  }
  return req.auth;
}

function handleUpload(req: Request, res: Response, next: NextFunction) {
  upload.single("file")(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") {
        next(
          new HttpError(
            413,
            "file_too_large",
            "Excel file must be 5 MB or smaller",
          ),
        );
        return;
      }
      next(new HttpError(400, "upload_failed", "Could not read uploaded file"));
      return;
    }
    if (err) {
      next(err);
      return;
    }
    next();
  });
}

export function createImportRouter(database: PrismaClient) {
  const router = Router();

  router.get("/imports/:type/template", authenticate(database), (req, res) => {
    const type = parseImportType(req.params.type);
    requireImportPermission(req, type);
    const meta = getImportTemplateMeta(type);
    const buffer = generateImportTemplate(type);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${meta.fileName}"`,
    );
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(buffer);
  });

  router.post(
    "/imports/:type",
    authenticate(database),
    (req, _res, next) => {
      try {
        const type = parseImportType(req.params.type);
        requireImportPermission(req, type);
        next();
      } catch (error) {
        next(error);
      }
    },
    requireCsrf,
    handleUpload,
    async (req, res) => {
      const type = parseImportType(req.params.type);
      const auth = requireImportPermission(req, type);
      const file = req.file;
      if (!file) {
        throw new HttpError(
          400,
          "missing_file",
          "An Excel (.xlsx) file upload is required",
        );
      }

      const lowerName = file.originalname.toLowerCase();
      if (!lowerName.endsWith(".xlsx")) {
        throw new HttpError(
          400,
          "invalid_file_type",
          "Only .xlsx Excel files are supported",
        );
      }

      const outcome = await importFromExcel(
        database,
        type,
        file.buffer,
        auth.userId,
        auth.roles,
      );

      if (!outcome.ok) {
        const fields: Record<string, string> = {};
        for (const rowError of outcome.errors) {
          fields[`row_${rowError.row}`] = rowError.errors.join("; ");
        }
        res.status(400).json({
          error: {
            code: "import_validation_failed",
            message: `Validation failed on ${outcome.errors.length} row(s). No records were saved.`,
            fields,
            rowErrors: outcome.errors,
          },
        });
        return;
      }

      res.status(201).json({
        type: outcome.type,
        importedCount: outcome.importedCount,
      });
    },
  );

  return router;
}
