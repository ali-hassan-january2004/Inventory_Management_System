import { useEffect, useState, type ReactNode } from "react";
import {
  ApiError,
  getDashboard,
  type AuthUser,
  type DashboardData,
} from "../../lib/api";

export function Dashboard({
  user,
  onNavigate,
}: {
  user: AuthUser;
  onNavigate: (
    view: "users" | "audit" | "reports" | "import" | "assets" | "my-items",
  ) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");
  const isAdmin = user.roles.some((role) => role.code === "SA");
  const canImport = user.roles.some((role) =>
    ["SA", "HR", "IT", "ST"].includes(role.code),
  );

  useEffect(() => {
    getDashboard(30, 60)
      .then(setData)
      .catch((cause) =>
        setError(
          cause instanceof ApiError
            ? cause.message
            : "Could not load dashboard metrics.",
        ),
      );
  }, []);

  const statuses = [
    ["IN_STOCK", "In stock"],
    ["ASSIGNED", "Assigned"],
    ["UNDER_REPAIR", "Under repair"],
    ["LOST", "Lost"],
    ["RETIRED", "Retired"],
  ] as const;

  return (
    <div>
      <div className="mb-6">
        <p className="text-sm font-medium text-blue-700">Dashboard</p>
        <h1 className="mt-1 text-2xl font-semibold">
          Welcome, {user.name.split(" ")[0]}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {data?.scope === "all"
            ? "Organisation-wide inventory summary."
            : data?.scope === "department"
              ? "Summary scoped to your department."
              : "Summary of your assigned items."}
        </p>
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {statuses.map(([key, label]) => (
              <div
                key={key}
                className="rounded-xl border border-slate-200 bg-white p-4"
              >
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-2xl font-semibold">
                  {data.assetsByStatus[key] ?? 0}
                </p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <MetricCard
              title="Total assets"
              value={String(data.totalAssets)}
              note={
                data.totalValue !== null
                  ? `PKR ${data.totalValue.toLocaleString()}`
                  : `${data.activeAllocations} active allocation(s)`
              }
            />
            {data.idleAssets && (
              <MetricCard
                title={`Idle assets (≥ ${data.idleAssets.thresholdDays}d)`}
                value={String(data.idleAssets.count)}
                note="In stock awaiting issue"
              />
            )}
            {data.lowStock && (
              <MetricCard
                title="Low stock alerts"
                value={String(data.lowStock.count)}
                note="At or below reorder level"
              />
            )}
            <MetricCard
              title="Expiring warranties"
              value={String(data.expiringWarranties.count)}
              note={`Within ${data.expiringWarranties.days} days (or expired)`}
            />
          </div>

          <div className="mt-6 grid gap-4 lg:grid-cols-2">
            {data.lowStock && (
              <Panel
                title="Low stock"
                action="Open reports"
                onAction={() => onNavigate("reports")}
              >
                {data.lowStock.items.length === 0 ? (
                  <p className="text-sm text-slate-500">All stock levels OK.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {data.lowStock.items.map((item, idx) => (
                      <li
                        key={`${item.itemId}-${item.locationId ?? idx}`}
                        className="flex justify-between py-2"
                      >
                        <span>
                          {item.itemName}
                          <span className="ml-1 text-xs text-slate-500">
                            ({item.locationName ?? "No stock"})
                          </span>
                        </span>
                        <span className="font-semibold text-red-700">
                          {item.balance} / {item.reorderLevel} {item.unit}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}

            <Panel
              title={`Pending acknowledgements (${data.pendingAcknowledgements.count})`}
              action="View my items"
              onAction={() => onNavigate("my-items")}
            >
              {data.pendingAcknowledgements.items.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No pending acknowledgements.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {data.pendingAcknowledgements.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between py-2"
                    >
                      <span>
                        {item.label} ·{" "}
                        <span className="text-slate-500">
                          {item.holderName}
                        </span>
                      </span>
                      {item.overdue && (
                        <span className="rounded bg-red-100 px-2 py-0.5 text-xs text-red-800">
                          Overdue
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {data.pendingLossApprovals && (
              <Panel
                title={`Pending loss approvals (${data.pendingLossApprovals.count})`}
              >
                {data.pendingLossApprovals.items.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No loss reports awaiting approval.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 text-sm">
                    {data.pendingLossApprovals.items.map((item) => (
                      <li key={item.id} className="py-2">
                        <div className="flex justify-between">
                          <span className="font-medium">{item.label}</span>
                          <span className="text-xs text-slate-500">
                            DH: {item.dhApproved ? "OK" : "Pending"} · Ops:{" "}
                            {item.opsApproved ? "OK" : "Pending"}
                          </span>
                        </div>
                        {item.lossNote && (
                          <p className="text-xs text-slate-600">
                            {item.lossNote}
                          </p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>
            )}

            <Panel
              title="Expiring warranties"
              action="Open reports"
              onAction={() => onNavigate("reports")}
            >
              {data.expiringWarranties.items.length === 0 ? (
                <p className="text-sm text-slate-500">
                  No upcoming warranty expiries.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {data.expiringWarranties.items.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between py-2"
                    >
                      <span>
                        {item.tag} · {item.itemName}
                      </span>
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          item.daysRemaining <= 7
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {item.daysRemaining < 0
                          ? `Expired ${Math.abs(item.daysRemaining)}d ago`
                          : `${item.daysRemaining}d`}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          </div>

          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <QuickCard
              title="Reports"
              description="Holdings by person and department, stock ledger, and exports."
              action="Open reports"
              onClick={() => onNavigate("reports")}
            />
            {canImport && (
              <QuickCard
                title="Excel import"
                description="Bulk load people, items, assets, and opening stock safely."
                action="Import data"
                onClick={() => onNavigate("import")}
              />
            )}
            {isAdmin && (
              <QuickCard
                title="User management"
                description="Create accounts, assign roles, and reset passwords."
                action="Manage users"
                onClick={() => onNavigate("users")}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function MetricCard({
  title,
  value,
  note,
}: {
  title: string;
  value: string;
  note: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="mt-1 text-2xl font-semibold">{value}</p>
      <p className="mt-1 text-xs text-slate-500">{note}</p>
    </div>
  );
}

function Panel({
  title,
  action,
  onAction,
  children,
}: {
  title: string;
  action?: string;
  onAction?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {action && onAction && (
          <button
            type="button"
            onClick={onAction}
            className="text-xs font-semibold text-blue-700 hover:underline"
          >
            {action} →
          </button>
        )}
      </div>
      {children}
    </div>
  );
}

function QuickCard({
  title,
  description,
  action,
  onClick,
}: {
  title: string;
  description: string;
  action: string;
  onClick: () => void;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-2 text-sm text-slate-600">{description}</p>
      <button
        type="button"
        className="mt-4 text-sm font-semibold text-blue-700 hover:underline"
        onClick={onClick}
      >
        {action} →
      </button>
    </div>
  );
}
