import { createHmac, timingSafeEqual } from "node:crypto";
import type { RequestHandler } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { env } from "../../config/env.js";
import { HttpError } from "../../lib/httpError.js";

export const SESSION_COOKIE_NAME = "__Host-ims_session";
export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function sessionSecret(): string {
  if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) {
    throw new HttpError(
      503,
      "auth_not_configured",
      "Authentication is not configured",
    );
  }
  return env.SESSION_SECRET;
}

export function hashSessionToken(token: string): string {
  return createHmac("sha256", sessionSecret()).update(token).digest("hex");
}

export function setSessionCookie(
  res: Parameters<RequestHandler>[1],
  token: string,
) {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; Max-Age=${SESSION_TTL_MS / 1000}; HttpOnly; Secure; SameSite=Lax`,
  );
}

export function clearSessionCookie(res: Parameters<RequestHandler>[1]) {
  res.append(
    "Set-Cookie",
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`,
  );
}

export const validateRequestOrigin: RequestHandler = (req, _res, next) => {
  try {
    validateSameOrigin(req.get("origin"));
    next();
  } catch (error) {
    next(error);
  }
};

function sessionTokenFromRequest(cookieHeader?: string): string | undefined {
  if (!cookieHeader) return undefined;

  for (const cookie of cookieHeader.split(";")) {
    const separator = cookie.indexOf("=");
    if (separator < 0) continue;
    if (cookie.slice(0, separator).trim() !== SESSION_COOKIE_NAME) continue;
    try {
      return decodeURIComponent(cookie.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function authenticate(
  database: PrismaClient,
  options: { allowPasswordChange?: boolean } = {},
): RequestHandler {
  return async (req, res, next) => {
    try {
      const token = sessionTokenFromRequest(req.headers.cookie);
      if (!token) {
        clearSessionCookie(res);
        throw new HttpError(401, "unauthenticated", "Sign in to continue");
      }

      const session = await database.session.findUnique({
        where: { tokenHash: hashSessionToken(token) },
        include: {
          user: {
            include: {
              person: true,
              roles: { include: { role: true } },
            },
          },
        },
      });
      const now = new Date();
      if (
        !session ||
        session.expiresAt <= now ||
        now.getTime() - session.lastSeenAt.getTime() >= SESSION_TTL_MS
      ) {
        if (session) {
          await database.session.deleteMany({ where: { id: session.id } });
        }
        clearSessionCookie(res);
        throw new HttpError(401, "session_expired", "Your session has expired");
      }

      if (session.user.status !== "ACTIVE") {
        await database.session.deleteMany({
          where: { userId: session.userId },
        });
        clearSessionCookie(res);
        throw new HttpError(
          401,
          "account_disabled",
          "This account is disabled",
        );
      }

      const expiresAt = new Date(now.getTime() + SESSION_TTL_MS);
      await database.session.update({
        where: { id: session.id },
        data: { lastSeenAt: now, expiresAt },
      });
      setSessionCookie(res, token);

      req.auth = {
        userId: session.user.id,
        sessionId: session.id,
        csrfToken: session.csrfToken,
        email: session.user.email,
        name: session.user.person.name,
        mustChangePassword: session.user.mustChangePassword,
        roles: session.user.roles.map(({ role }) => role.code),
      };

      if (session.user.mustChangePassword && !options.allowPasswordChange) {
        throw new HttpError(
          403,
          "password_change_required",
          "Change your temporary password before continuing",
        );
      }

      next();
    } catch (error) {
      next(error);
    }
  };
}

export const requireCsrf: RequestHandler = (req, _res, next) => {
  try {
    const auth = req.auth;
    const supplied = req.get("x-csrf-token");
    if (!auth || !supplied) {
      throw new HttpError(403, "csrf_invalid", "Request verification failed");
    }

    validateSameOrigin(req.get("origin"));

    const expectedBytes = Buffer.from(auth.csrfToken);
    const suppliedBytes = Buffer.from(supplied);
    if (
      expectedBytes.length !== suppliedBytes.length ||
      !timingSafeEqual(expectedBytes, suppliedBytes)
    ) {
      throw new HttpError(403, "csrf_invalid", "Request verification failed");
    }

    next();
  } catch (error) {
    next(error);
  }
};

function validateSameOrigin(origin?: string) {
  if (!origin) return;
  try {
    if (new URL(origin).origin === new URL(env.APP_URL).origin) return;
  } catch {
    // Malformed Origin headers are rejected below with other cross-origin requests.
  }
  throw new HttpError(403, "origin_invalid", "Request verification failed");
}

export function requireRoles(...allowedRoles: string[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.auth) {
      next(new HttpError(401, "unauthenticated", "Sign in to continue"));
      return;
    }
    if (!allowedRoles.some((role) => req.auth?.roles.includes(role))) {
      next(new HttpError(403, "forbidden", "You do not have permission"));
      return;
    }
    next();
  };
}
