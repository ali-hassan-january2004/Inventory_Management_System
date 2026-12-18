import { Router } from "express";
import { changePasswordSchema, loginSchema } from "@ims/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { HttpError } from "../../lib/httpError.js";
import { changePassword, currentUser, login, logout } from "./service.js";
import { loginRateLimit } from "./rateLimit.js";
import {
  authenticate,
  clearSessionCookie,
  requireCsrf,
  setSessionCookie,
  validateRequestOrigin,
} from "./session.js";

export function createAuthRouter(database: PrismaClient) {
  const router = Router();

  router.post(
    "/login",
    validateRequestOrigin,
    loginRateLimit,
    async (req, res) => {
      const input = loginSchema.parse(req.body);
      const result = await login(database, input.email, input.password);
      setSessionCookie(res, result.token);
      res.status(200).json({ user: result.user, csrfToken: result.csrfToken });
    },
  );

  router.get(
    "/me",
    authenticate(database, { allowPasswordChange: true }),
    async (req, res) => {
      if (!req.auth)
        throw new HttpError(401, "unauthenticated", "Sign in to continue");
      res.json({
        user: await currentUser(database, req.auth.userId),
        csrfToken: req.auth.csrfToken,
      });
    },
  );

  router.post(
    "/logout",
    authenticate(database, { allowPasswordChange: true }),
    requireCsrf,
    async (req, res) => {
      if (!req.auth)
        throw new HttpError(401, "unauthenticated", "Sign in to continue");
      await logout(database, req.auth.userId, req.auth.sessionId);
      clearSessionCookie(res);
      res.status(204).end();
    },
  );

  router.post(
    "/change-password",
    authenticate(database, { allowPasswordChange: true }),
    requireCsrf,
    async (req, res) => {
      if (!req.auth)
        throw new HttpError(401, "unauthenticated", "Sign in to continue");
      const input = changePasswordSchema.parse(req.body);
      const user = await changePassword(database, {
        userId: req.auth.userId,
        sessionId: req.auth.sessionId,
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
      });
      res.json({ user });
    },
  );

  return router;
}
