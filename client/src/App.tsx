import { useEffect, useState, type FormEvent } from "react";
import { roleOptions, type RoleCode } from "@ims/shared";
import {
  ApiError,
  createUser,
  getCurrentUser,
  listAudit,
  listNotifications,
  listUsers,
  resetUserPassword,
  signIn,
  signOut,
  updatePassword,
  updateUser,
  type AuditRow,
  type AuthUser,
  type UserRow,
} from "./lib/api";
import { ChangePasswordForm } from "./features/auth/ChangePasswordForm";
import { LoginForm } from "./features/auth/LoginForm";
import { MasterData } from "./features/master-data/MasterData";
import { StockWorkspace } from "./features/stock/StockWorkspace";
import { MyItems } from "./features/allocation/MyItems";
import { AssetWorkspace } from "./features/assets/AssetWorkspace";
import { AllocationWorkspace } from "./features/allocation/AllocationWorkspace";
import { Dashboard } from "./features/dashboard/Dashboard";
import { ImportWorkspace } from "./features/import/ImportWorkspace";
import { ReportsWorkspace } from "./features/reports/ReportsWorkspace";
import { RequestsWorkspace } from "./features/requests/RequestsWorkspace";
import { NotificationsWorkspace } from "./features/notifications/NotificationsWorkspace";
import { LifecycleWorkspace } from "./features/lifecycle/LifecycleWorkspace";
import { MaintenanceWorkspace } from "./features/maintenance/MaintenanceWorkspace";

export function App() {
  const [user, setUser] = useState<AuthUser>();
  const [checking, setChecking] = useState(true);
  const [loginError, setLoginError] = useState<string>();

  useEffect(() => {
    getCurrentUser()
      .then(setUser)
      .catch(() => setUser(undefined))
      .finally(() => setChecking(false));
  }, []);

  if (checking) return <Centered>Checking your session…</Centered>;
  if (!user) {
    return (
      <LoginForm
        error={loginError}
        onSubmit={async (email, password) => {
          try {
            setUser(await signIn(email, password));
            setLoginError(undefined);
          } catch (error) {
            setLoginError(messageOf(error));
          }
        }}
      />
    );
  }
  if (user.mustChangePassword) {
    return (
      <ChangePasswordForm
        forced
        onSubmit={async (current, next) =>
          setUser(await updatePassword(current, next))
        }
      />
    );
  }
  return (
    <Workspace
      user={user}
      onSignOut={async () => {
        await signOut();
        setUser(undefined);
      }}
    />
  );
}

function Workspace({
  user,
  onSignOut,
}: {
  user: AuthUser;
  onSignOut: () => Promise<void>;
}) {
  const isStore = user.roles.some((role) => ["ST", "IT"].includes(role.code));
  const isAssetManager = user.roles.some((role) =>
    ["SA", "ST", "IT"].includes(role.code),
  );
  const canImport = user.roles.some((role) =>
    ["SA", "HR", "IT", "ST"].includes(role.code),
  );
  const canLifecycle = user.roles.some((role) =>
    ["SA", "HR", "IT", "ST", "DH", "MG", "AU"].includes(role.code),
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [view, setView] = useState<
    | "home"
    | "users"
    | "audit"
    | "password"
    | "master"
    | "stock"
    | "my-items"
    | "assets"
    | "allocation"
    | "asset-detail"
    | "reports"
    | "import"
    | "requests"
    | "notifications"
    | "lifecycle"
    | "maintenance"
  >(() =>
    window.location.pathname.startsWith("/assets/") ? "asset-detail" : "home",
  );
  useEffect(() => {
    listNotifications(true)
      .then((res) => setUnreadCount(res.unreadCount))
      .catch(() => {});
  }, []);
  const isAdmin = user.roles.some((role) => role.code === "SA");
  const canAudit = isAdmin || user.roles.some((role) => role.code === "AU");
  const initials = user.name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4">
          <button
            className="flex items-center gap-3 text-left"
            onClick={() => setView("home")}
          >
            <span className="flex size-10 items-center justify-center rounded-xl bg-blue-700 font-bold text-white">
              IMS
            </span>
            <span>
              <strong className="block text-sm">Inventory Management</strong>
              <small className="text-slate-500">Administration workspace</small>
            </span>
          </button>
          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold">{user.name}</p>
              <p className="text-xs text-slate-500">
                {user.roles.map((role) => role.name).join(", ")}
              </p>
            </div>
            <span className="flex size-10 items-center justify-center rounded-full bg-blue-100 text-sm font-semibold text-blue-800">
              {initials}
            </span>
            <button
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50"
              onClick={() => void onSignOut()}
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <div className="mx-auto grid max-w-7xl gap-6 px-5 py-7 md:grid-cols-[220px_1fr]">
        <nav
          className="h-fit rounded-xl border border-slate-200 bg-white p-3"
          aria-label="Main navigation"
        >
          <NavButton active={view === "home"} onClick={() => setView("home")}>
            Overview
          </NavButton>
          <NavButton
            active={view === "master"}
            onClick={() => setView("master")}
          >
            Master data
          </NavButton>
          {isStore && (
            <NavButton
              active={view === "stock"}
              onClick={() => setView("stock")}
            >
              Stock
            </NavButton>
          )}
          {isAssetManager && (
            <>
              <NavButton
                active={view === "assets"}
                onClick={() => setView("assets")}
              >
                Assets
              </NavButton>
              <NavButton
                active={view === "allocation"}
                onClick={() => setView("allocation")}
              >
                Issue and return
              </NavButton>
            </>
          )}
          <NavButton
            active={view === "my-items"}
            onClick={() => setView("my-items")}
          >
            My items
          </NavButton>
          <NavButton
            active={view === "requests"}
            onClick={() => setView("requests")}
          >
            Requests
          </NavButton>
          <NavButton
            active={view === "notifications"}
            onClick={() => setView("notifications")}
          >
            {unreadCount > 0
              ? `Notifications (${unreadCount})`
              : "Notifications"}
          </NavButton>
          {canLifecycle && (
            <NavButton
              active={view === "lifecycle"}
              onClick={() => setView("lifecycle")}
            >
              Onboarding & exit
            </NavButton>
          )}
          <NavButton
            active={view === "maintenance"}
            onClick={() => setView("maintenance")}
          >
            Maintenance & Repairs
          </NavButton>
          <NavButton
            active={view === "reports"}
            onClick={() => setView("reports")}
          >
            Reports
          </NavButton>
          {canImport && (
            <NavButton
              active={view === "import"}
              onClick={() => setView("import")}
            >
              Import data
            </NavButton>
          )}
          {isAdmin && (
            <>
              <NavButton
                active={view === "users"}
                onClick={() => setView("users")}
              >
                User management
              </NavButton>
            </>
          )}
          {canAudit && (
            <NavButton
              active={view === "audit"}
              onClick={() => setView("audit")}
            >
              Audit log
            </NavButton>
          )}
          <NavButton
            active={view === "password"}
            onClick={() => setView("password")}
          >
            Change password
          </NavButton>
        </nav>
        <main className="min-w-0">
          {view === "master" && <MasterData user={user} />}
          {view === "home" && (
            <Dashboard user={user} onNavigate={(next) => setView(next)} />
          )}
          {view === "reports" && <ReportsWorkspace user={user} />}
          {view === "requests" && <RequestsWorkspace user={user} />}
          {view === "notifications" && (
            <NotificationsWorkspace onUnreadChange={setUnreadCount} />
          )}
          {view === "lifecycle" && canLifecycle && (
            <LifecycleWorkspace user={user} />
          )}
          {view === "maintenance" && (
            <MaintenanceWorkspace />
          )}
          {view === "import" && canImport && <ImportWorkspace user={user} />}
          {view === "stock" && isStore && <StockWorkspace />}
          {view === "my-items" && <MyItems />}
          {view === "assets" && isAssetManager && <AssetWorkspace canManage />}
          {view === "asset-detail" && <AssetWorkspace canManage={false} />}
          {view === "allocation" && isAssetManager && <AllocationWorkspace />}
          {view === "users" && isAdmin && <UserManagement />}
          {view === "audit" && canAudit && <AuditViewer />}
          {view === "password" && (
            <ChangePasswordForm
              forced={false}
              onSubmit={async (current, next) => {
                await updatePassword(current, next);
                setView("home");
              }}
            />
          )}
        </main>
      </div>
    </div>
  );
}

function UserManagement() {
  const [items, setItems] = useState<UserRow[]>([]);
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const refresh = () =>
    listUsers(1, search)
      .then((result) => setItems(result.items))
      .catch((cause) => setError(messageOf(cause)));
  useEffect(() => {
    void refresh();
  }, [search]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");
    const form = event.currentTarget;
    const data = new FormData(form);
    const roles = data.getAll("roles").map(String) as RoleCode[];
    try {
      await createUser({
        employeeCode: String(data.get("employeeCode")),
        name: String(data.get("name")),
        designation: String(data.get("designation")) || undefined,
        email: String(data.get("email")),
        temporaryPassword: String(data.get("temporaryPassword")),
        roles,
      });
      form.reset();
      setNotice("Account created.");
      await refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function changeStatus(item: UserRow) {
    try {
      await updateUser(item.id, {
        status: item.status === "ACTIVE" ? "DISABLED" : "ACTIVE",
      });
      setNotice(
        `Account ${item.status === "ACTIVE" ? "disabled" : "enabled"}.`,
      );
      await refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  async function resetPassword(item: UserRow) {
    try {
      const result = await resetUserPassword(item.id);
      setNotice(
        `Temporary password for ${item.email}: ${result.temporaryPassword}`,
      );
      await refresh();
    } catch (cause) {
      setError(messageOf(cause));
    }
  }
  return (
    <>
      <PageHeading
        title="User management"
        detail="Create accounts and control access across your organization."
      />
      {notice && <Notice>{notice}</Notice>}
      {error && <Notice error>{error}</Notice>}
      <form
        onSubmit={submit}
        className="mb-6 rounded-xl border border-slate-200 bg-white p-5"
      >
        <h2 className="mb-4 font-semibold">Create account</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Input name="employeeCode" label="Employee ID" required />{" "}
          <Input name="name" label="Full name" required />{" "}
          <Input name="designation" label="Job title" />
          <Input name="email" label="Email" type="email" required />{" "}
          <Input
            name="temporaryPassword"
            label="Temporary password (10+ characters)"
            type="password"
            minLength={10}
            required
          />
          <label className="text-sm">
            Roles{" "}
            <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              {roleOptions.map((role) => (
                <span
                  key={role.code}
                  className="inline-flex items-center gap-1 text-xs"
                >
                  <input
                    type="checkbox"
                    name="roles"
                    value={role.code}
                    defaultChecked={role.code === "EM"}
                  />
                  {role.code}
                </span>
              ))}
            </span>
          </label>
        </div>
        <button className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
          Create user
        </button>
      </form>
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4">
          <h2 className="font-semibold">Accounts</h2>
          <input
            aria-label="Search users"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Search name, email, ID"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Roles</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="px-4 py-3">
                    <strong className="block">{item.name}</strong>
                    <span className="text-slate-500">
                      {item.email} · {item.employeeCode}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    {item.roles.map((role) => role.code).join(", ")}
                  </td>
                  <td className="px-4 py-3">{item.status}</td>
                  <td className="space-x-2 whitespace-nowrap px-4 py-3">
                    <button
                      className="text-blue-700 hover:underline"
                      onClick={() => void changeStatus(item)}
                    >
                      {item.status === "ACTIVE" ? "Disable" : "Enable"}
                    </button>
                    <button
                      className="text-blue-700 hover:underline"
                      onClick={() => void resetPassword(item)}
                    >
                      Reset password
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {items.length === 0 && (
            <p className="p-6 text-center text-sm text-slate-500">
              No accounts found.
            </p>
          )}
        </div>
      </section>
    </>
  );
}

function AuditViewer() {
  const [items, setItems] = useState<AuditRow[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    listAudit(1, search)
      .then((result) => setItems(result.items))
      .catch((cause) => setError(messageOf(cause)));
  }, [search]);
  return (
    <>
      <PageHeading
        title="Audit log"
        detail="Read-only record of account and access changes."
      />
      {error && <Notice error>{error}</Notice>}
      <div className="mb-4">
        <input
          aria-label="Search audit log"
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          placeholder="Search actions and entities"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </div>
      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[700px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Time</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Record</th>
              <th className="px-4 py-3">Changes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap px-4 py-3">
                  {new Date(row.at).toLocaleString()}
                </td>
                <td className="px-4 py-3">{row.actor?.name ?? "System"}</td>
                <td className="px-4 py-3">{row.action}</td>
                <td className="px-4 py-3">
                  {row.entity} · {row.entityId.slice(0, 8)}
                </td>
                <td className="max-w-sm px-4 py-3 text-xs text-slate-600">
                  {JSON.stringify({ before: row.before, after: row.after })}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {items.length === 0 && (
          <p className="p-6 text-center text-sm text-slate-500">
            No audit records found.
          </p>
        )}
      </section>
    </>
  );
}

function PageHeading({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="mb-6">
      <h1 className="text-2xl font-semibold">{title}</h1>
      <p className="mt-1 text-sm text-slate-600">{detail}</p>
    </div>
  );
}
function Input({
  name,
  label,
  type = "text",
  required = false,
  minLength,
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  minLength?: number;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <input
        className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
        name={name}
        type={type}
        required={required}
        minLength={minLength}
      />
    </label>
  );
}
function NavButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      className={`mb-1 block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium ${active ? "bg-blue-50 text-blue-800" : "text-slate-600 hover:bg-slate-50"}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
function Notice({
  children,
  error = false,
}: {
  children: string;
  error?: boolean;
}) {
  return (
    <p
      className={`mb-4 rounded-lg px-4 py-3 text-sm ${error ? "bg-red-50 text-red-800" : "bg-green-50 text-green-800"}`}
      role="status"
    >
      {children}
    </p>
  );
}
function Centered({ children }: { children: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 text-slate-600">
      {children}
    </main>
  );
}
function messageOf(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : "The request could not be completed.";
}
