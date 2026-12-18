import type { RequestHandler } from "express";
import { HttpError } from "../../lib/httpError.js";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS_PER_IP = 20;

type Window = { startedAt: number; attempts: number };
const windows = new Map<string, Window>();
let requestsSinceCleanup = 0;

export const loginRateLimit: RequestHandler = (req, res, next) => {
  const now = Date.now();
  const key = req.ip ?? req.socket.remoteAddress ?? "unknown";
  let window = windows.get(key);

  if (!window || now - window.startedAt >= WINDOW_MS) {
    window = { startedAt: now, attempts: 0 };
    windows.set(key, window);
  }

  if (window.attempts >= MAX_ATTEMPTS_PER_IP) {
    const retryAfter = Math.max(
      1,
      Math.ceil((WINDOW_MS - (now - window.startedAt)) / 1000),
    );
    res.setHeader("Retry-After", String(retryAfter));
    next(
      new HttpError(
        429,
        "login_rate_limited",
        "Too many sign-in attempts. Try again later.",
        { retryAfter: String(retryAfter) },
      ),
    );
    return;
  }

  window.attempts += 1;
  requestsSinceCleanup += 1;
  if (requestsSinceCleanup >= 1000) {
    for (const [address, entry] of windows) {
      if (now - entry.startedAt >= WINDOW_MS) windows.delete(address);
    }
    requestsSinceCleanup = 0;
  }

  next();
};
