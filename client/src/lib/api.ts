import type { RoleCode } from "@ims/shared";

const apiPrefix = "/api/v1";
let csrfToken: string | undefined;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }
}

type ApiErrorBody = {
  error?: {
    code?: string;
    message?: string;
    fields?: Record<string, string>;
  };
};

export type AuthUser = {
  id: string;
  email: string;
  status: "ACTIVE" | "DISABLED";
  mustChangePassword: boolean;
  name: string;
  employeeCode: string;
  roles: Array<{ code: RoleCode; name: string }>;
};

export type UserRow = AuthUser;

export type AuditRow = {
  id: string;
  actor: { email: string; name: string } | null;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
  at: string;
};

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body) headers.set("Content-Type", "application/json");
  if (!["GET", "HEAD", "OPTIONS"].includes(method) && csrfToken) {
    headers.set("X-CSRF-Token", csrfToken);
  }

  const response = await fetch(`${apiPrefix}${path}`, {
    ...options,
    headers,
    credentials: "same-origin",
  });

  if (response.status === 204) return undefined as T;
  const body = (await response.json().catch(() => ({}))) as T & ApiErrorBody;
  if (!response.ok) {
    const error = body.error;
    throw new ApiError(
      response.status,
      error?.code ?? "request_failed",
      error?.message ?? "The request could not be completed",
      error?.fields ?? {},
    );
  }
  return body;
}

export async function getCurrentUser() {
  const result = await request<{ user: AuthUser; csrfToken: string }>(
    "/auth/me",
  );
  csrfToken = result.csrfToken;
  return result.user;
}

export async function signIn(email: string, password: string) {
  const result = await request<{ user: AuthUser; csrfToken: string }>(
    "/auth/login",
    {
      method: "POST",
      body: JSON.stringify({ email, password }),
    },
  );
  csrfToken = result.csrfToken;
  return result.user;
}

export async function signOut() {
  try {
    await request<void>("/auth/logout", { method: "POST" });
  } finally {
    csrfToken = undefined;
  }
}

export async function updatePassword(
  currentPassword: string,
  newPassword: string,
) {
  const result = await request<{ user: AuthUser }>("/auth/change-password", {
    method: "POST",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
  return result.user;
}

export async function listUsers(page = 1, search = "") {
  const query = new URLSearchParams({ page: String(page), limit: "20" });
  if (search) query.set("search", search);
  return request<{
    items: UserRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/users?${query}`);
}

export async function createUser(input: {
  employeeCode: string;
  name: string;
  designation?: string;
  email: string;
  temporaryPassword: string;
  roles: RoleCode[];
}) {
  return request<{ user: UserRow }>("/users", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function updateUser(
  userId: string,
  changes: { status?: "ACTIVE" | "DISABLED"; roles?: RoleCode[] },
) {
  return request<{ user: UserRow }>(`/users/${encodeURIComponent(userId)}`, {
    method: "PATCH",
    body: JSON.stringify(changes),
  });
}

export async function resetUserPassword(userId: string) {
  return request<{ temporaryPassword: string }>(
    `/users/${encodeURIComponent(userId)}/reset-password`,
    { method: "POST", body: "{}" },
  );
}

export async function listAudit(page = 1, search = "") {
  const query = new URLSearchParams({ page: String(page), limit: "20" });
  if (search) query.set("search", search);
  return request<{
    items: AuditRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/audit?${query}`);
}
