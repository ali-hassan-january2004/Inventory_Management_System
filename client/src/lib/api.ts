import type {
  RoleCode,
  assetSchema,
  assetStatusTransitionSchema,
  StockMovementListQuery,
  categorySchema,
  departmentSchema,
  itemSchema,
  locationSchema,
  personSchema,
  stockMovementSchema,
  stockCountSchema,
} from "@ims/shared";
import type { z } from "zod";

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

export type DepartmentRow = {
  id: string;
  name: string;
  headPersonId: string | null;
  head: { id: string; employeeCode: string; name: string } | null;
  _count?: { people: number; locations: number };
};

export type PersonRow = {
  id: string;
  employeeCode: string;
  name: string;
  departmentId: string | null;
  department: { id: string; name: string } | null;
  designation: string | null;
  type: "EMPLOYEE" | "INTERN" | "CONTRACTOR" | "SUPPORT";
  status: "ACTIVE" | "INACTIVE";
  joinDate: string | null;
  endDate: string | null;
  user: { id: string; email: string; status: string } | null;
};

export type LocationRow = {
  id: string;
  name: string;
  type: "FLOOR" | "ROOM" | "STORE";
  parentId: string | null;
  parent: { id: string; name: string; type: string } | null;
  departmentId: string | null;
  department: { id: string; name: string } | null;
};

export type CategoryRow = {
  id: string;
  name: string;
  code: string;
  trackingType: "ASSET" | "QUANTITY";
  returnable: boolean;
  hasStorage: boolean;
  ownerRoleId: string;
  ownerRole: { code: "IT" | "ST"; name: string };
  depreciationYears: number | null;
  customFields: Array<{
    key: string;
    label: string;
    type: string;
    required: boolean;
  }>;
  isActive: boolean;
  _count?: { items: number };
};

export type ItemRow = {
  id: string;
  categoryId: string;
  category: CategoryRow;
  name: string;
  brand: string | null;
  model: string | null;
  unit: string;
  reorderLevel: number;
  isActive: boolean;
  photoUrl: string | null;
};

export type StockBalanceRow = {
  itemId: string;
  locationId: string;
  balance: number;
  item: Pick<ItemRow, "id" | "name" | "unit" | "reorderLevel">;
  location: Pick<LocationRow, "id" | "name" | "type">;
  lowStock: boolean;
};

export type StockMovementRow = {
  id: string;
  itemId: string;
  locationId: string;
  type: z.infer<typeof stockMovementSchema>["type"];
  quantity: number;
  reason: string | null;
  reference: string | null;
  createdAt: string;
  item: Pick<ItemRow, "id" | "name" | "unit">;
  location: Pick<LocationRow, "id" | "name" | "type">;
  createdBy: { id: string; name: string; email: string };
};

export type StockCountRow = {
  id: string;
  locationId: string;
  itemId: string;
  systemQuantity: number;
  countedQuantity: number | null;
  status: "OPEN" | "APPROVED";
  notes: string | null;
  createdAt: string;
  approvedAt: string | null;
  location: Pick<LocationRow, "id" | "name" | "type">;
  item: Pick<ItemRow, "id" | "name" | "unit" | "reorderLevel">;
  createdBy: { id: string; name: string; email: string };
  approvedBy: { id: string; name: string; email: string } | null;
  variance: number | null;
};

export type DepartmentInput = z.infer<typeof departmentSchema>;
export type PersonInput = z.infer<typeof personSchema>;
export type LocationInput = z.infer<typeof locationSchema>;
export type CategoryInput = z.infer<typeof categorySchema>;
export type ItemInput = z.infer<typeof itemSchema>;

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const method = (options.method ?? "GET").toUpperCase();
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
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

function listQuery(page: number, search: string, limit = 20) {
  const query = new URLSearchParams({
    page: String(page),
    limit: String(limit),
  });
  if (search) query.set("search", search);
  return query;
}

function jsonBody(body: unknown): RequestInit {
  return { method: "POST", body: JSON.stringify(body) };
}

export async function listDepartments(page = 1, search = "") {
  return request<{
    items: DepartmentRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/departments?${listQuery(page, search, 100)}`);
}

export async function saveDepartment(input: DepartmentInput, id?: string) {
  return request<{ department: DepartmentRow }>(
    id ? `/departments/${id}` : "/departments",
    {
      ...jsonBody(input),
      method: id ? "PATCH" : "POST",
    },
  );
}

export async function listPeople(page = 1, search = "", status = "") {
  const query = listQuery(page, search, 100);
  if (status) query.set("status", status);
  return request<{
    items: PersonRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/people?${query}`);
}

export async function savePerson(input: PersonInput, id?: string) {
  return request<{ person: PersonRow }>(id ? `/people/${id}` : "/people", {
    ...jsonBody(input),
    method: id ? "PATCH" : "POST",
  });
}

export async function listLocations(page = 1, search = "", type = "") {
  const query = listQuery(page, search, 100);
  if (type) query.set("type", type);
  return request<{
    items: LocationRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/locations?${query}`);
}

export async function saveLocation(input: LocationInput, id?: string) {
  return request<{ location: LocationRow }>(
    id ? `/locations/${id}` : "/locations",
    {
      ...jsonBody(input),
      method: id ? "PATCH" : "POST",
    },
  );
}

export async function listStockBalances(page = 1, search = "", limit = 50) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search) query.set("search", search);
  return request<{ items: StockBalanceRow[] }>(`/stock?${query}`);
}

export async function listStockMovements(params: Partial<StockMovementListQuery> = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value) query.set(key, String(value));
  });
  return request<{ items: StockMovementRow[] }>(`/stock/movements?${query}`);
}

export async function recordStockMovement(input: z.infer<typeof stockMovementSchema>) {
  return request<{ movement: StockMovementRow; balance: number }>(`/stock/movements`, {
    ...jsonBody(input),
    method: "POST",
  });
}

export async function listStockCounts() {
  return request<{ items: StockCountRow[] }>(`/stock/counts`);
}

export async function createStockCount(input: z.infer<typeof stockCountSchema>) {
  return request<{ count: StockCountRow }>(`/stock/counts`, {
    ...jsonBody(input),
    method: "POST",
  });
}

export async function approveStockCount(id: string) {
  return request<{ count: StockCountRow }>(`/stock/counts/${id}/approve`, {
    method: "POST",
  });
}

export async function listCategories(page = 1, search = "", active?: boolean) {
  const query = listQuery(page, search, 100);
  if (active !== undefined) query.set("active", String(active));
  return request<{
    items: CategoryRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/categories?${query}`);
}

export async function saveCategory(input: CategoryInput, id?: string) {
  return request<{ category: CategoryRow }>(
    id ? `/categories/${id}` : "/categories",
    {
      ...jsonBody(input),
      method: id ? "PATCH" : "POST",
    },
  );
}

export async function setCategoryActive(id: string, isActive: boolean) {
  return request<{ category: CategoryRow }>(`/categories/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
}

export async function listItems(page = 1, search = "", active?: boolean) {
  const query = listQuery(page, search, 100);
  if (active !== undefined) query.set("active", String(active));
  return request<{
    items: ItemRow[];
    page: number;
    limit: number;
    total: number;
  }>(`/items?${query}`);
}

export async function saveItem(input: ItemInput, id?: string) {
  return request<{ item: ItemRow }>(id ? `/items/${id}` : "/items", {
    ...jsonBody(input),
    method: id ? "PATCH" : "POST",
  });
}

export async function setItemActive(id: string, isActive: boolean) {
  return request<{ item: ItemRow }>(`/items/${id}`, {
    method: "PATCH",
    body: JSON.stringify({ isActive }),
  });
}

export async function uploadItemPhoto(id: string, file: File) {
  const headers = new Headers({ "Content-Type": file.type });
  if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
  const response = await fetch(
    `${apiPrefix}/items/${encodeURIComponent(id)}/photo`,
    {
      method: "POST",
      headers,
      body: file,
      credentials: "same-origin",
    },
  );
  const body = (await response.json().catch(() => ({}))) as {
    photoUrl?: string;
    error?: {
      code?: string;
      message?: string;
      fields?: Record<string, string>;
    };
  };
  if (!response.ok) {
    throw new ApiError(
      response.status,
      body.error?.code ?? "request_failed",
      body.error?.message ?? "The upload could not be completed",
      body.error?.fields ?? {},
    );
  }
  return body.photoUrl;
}

export async function removeItemPhoto(id: string) {
  await request<void>(`/items/${encodeURIComponent(id)}/photo`, {
    method: "DELETE",
  });
}

export type MyAllocation = {
  id: string;
  quantity: number;
  issuedAt: string;
  dueAt: string | null;
  returnedAt: string | null;
  acknowledgedAt: string | null;
  asset?: { tag: string; item?: { name: string } } | null;
  item?: { name: string } | null;
  department?: { name: string } | null;
};

export async function listMyItems() {
  return request<{ items: MyAllocation[]; total: number }>("/my-items");
}

export type AssetInput = z.infer<typeof assetSchema>;
export type AssetRow = AssetInput & { id: string; status: string; item: ItemRow; location: LocationRow | null; createdAt: string };
export async function listAssets(search = "") {
  const query = new URLSearchParams({ page: "1", limit: "100" });
  if (search) query.set("search", search);
  return request<{ items: AssetRow[]; total: number }>(`/assets?${query}`);
}
export async function saveAsset(input: AssetInput) {
  return request<{ asset: AssetRow }>("/assets", { ...jsonBody(input), method: "POST" });
}
export async function getAsset(id: string) {
  return request<{ asset: AssetRow }>(`/assets/${encodeURIComponent(id)}`);
}
export async function getAssetHistory(id: string) {
  return request<{ audits: AuditRow[]; allocations: Array<Record<string, unknown>> }>(`/assets/${encodeURIComponent(id)}/history`);
}
export async function changeAssetStatus(id: string, input: z.infer<typeof assetStatusTransitionSchema>) {
  return request<{ asset: AssetRow }>(`/assets/${encodeURIComponent(id)}/status`, { ...jsonBody(input), method: "PATCH" });
}
export async function saveAssetComponent(id: string, input: { action: "INSTALL" | "REMOVE"; name: string; serial?: string; notes?: string }) {
  return request<{ asset: AssetRow }>(`/assets/${encodeURIComponent(id)}/components`, { ...jsonBody(input), method: "POST" });
}
export async function recordAssetWipe(id: string) {
  return request<{ asset: AssetRow }>(`/assets/${encodeURIComponent(id)}/wipe`, { ...jsonBody({}), method: "POST" });
}
export type AllocationRow = MyAllocation & { assetId: string | null; itemId: string | null; returnedQuantity: number; personId: string | null; departmentId: string | null; returnCondition: string | null };
export async function listAllocations() {
  return request<{ items: AllocationRow[]; total: number }>("/allocations?status=active&limit=100");
}
export async function issueAllocation(input: { assetId?: string; itemId?: string; quantity?: number; personId?: string; departmentId?: string; dueAt?: string }) {
  return request<AllocationRow>("/allocations", { ...jsonBody(input), method: "POST" });
}
export async function acknowledgeAllocation(id: string, signature?: string) {
  return request<AllocationRow>(`/allocations/${id}/acknowledge`, { ...jsonBody({ signature }), method: "POST" });
}
export async function returnAllocation(id: string, condition: string, returnedQuantity = 1) {
  return request<AllocationRow>(`/allocations/${id}/return`, { ...jsonBody({ condition, returnedQuantity }), method: "POST" });
}
export async function transferAllocation(id: string, input: { toPersonId?: string; toDepartmentId?: string }) {
  return request<AllocationRow>(`/allocations/${id}/transfer`, { ...jsonBody(input), method: "POST" });
}
export async function reportAllocationLoss(id: string, notes: string) {
  return request<AllocationRow>(`/allocations/${id}/loss`, { ...jsonBody({ notes }), method: "POST" });
}
export async function approveAllocationLoss(id: string) {
  return request<AllocationRow>(`/allocations/${id}/loss/approve`, { ...jsonBody({}), method: "POST" });
}
