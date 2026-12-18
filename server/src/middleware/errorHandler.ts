import type { ErrorRequestHandler, RequestHandler } from "express";
import { ZodError } from "zod";
import { HttpError } from "../lib/httpError.js";

export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: "not_found",
      message: `No route for ${req.method} ${req.path}`,
      fields: {},
    },
  });
};

export const errorHandler: ErrorRequestHandler = (_err, _req, res, _next) => {
  if (
    typeof _err === "object" &&
    _err !== null &&
    "type" in _err &&
    _err.type === "entity.too.large"
  ) {
    res.status(413).json({
      error: {
        code: "payload_too_large",
        message: "The request payload exceeds the allowed size",
        fields: {},
      },
    });
    return;
  }

  if (_err instanceof HttpError) {
    res.status(_err.status).json({
      error: { code: _err.code, message: _err.message, fields: _err.fields },
    });
    return;
  }

  if (_err instanceof ZodError) {
    const fields: Record<string, string> = {};
    for (const issue of _err.issues) {
      const field = issue.path.join(".") || "request";
      fields[field] ??= issue.message;
    }
    res.status(400).json({
      error: {
        code: "validation_failed",
        message: "Check the highlighted fields",
        fields,
      },
    });
    return;
  }

  const prismaCode =
    typeof _err === "object" && _err !== null && "code" in _err
      ? String(_err.code)
      : undefined;
  if (prismaCode === "P2002" || prismaCode === "P2003") {
    res.status(409).json({
      error: {
        code: "conflict",
        message: "The change conflicts with an existing record",
        fields: {},
      },
    });
    return;
  }
  if (prismaCode === "P2025") {
    res.status(404).json({
      error: { code: "not_found", message: "Record not found", fields: {} },
    });
    return;
  }

  console.error("request_failed", {
    name:
      typeof _err === "object" && _err !== null && "name" in _err
        ? String(_err.name)
        : "unknown_error",
  });
  res.status(500).json({
    error: {
      code: "internal_error",
      message: "Something went wrong",
      fields: {},
    },
  });
};
