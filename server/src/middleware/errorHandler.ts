import type { ErrorRequestHandler, RequestHandler } from "express";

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
  console.error("request_failed");
  res.status(500).json({
    error: {
      code: "internal_error",
      message: "Something went wrong",
      fields: {},
    },
  });
};
