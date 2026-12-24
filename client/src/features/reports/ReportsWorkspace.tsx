import { useEffect, useState } from "react";
import {
  ApiError,
  getAssetHistoryReport,
  getExpiriesReport,
  getHoldingsExportUrl,
  getHoldingsReport,
  getIdleAssetsReport,
  getLowStockReport,
  getStockLedgerReport,
  type AuthUser,
  type ExpiryRow,
  type HoldingGroup,
  type HoldingLine,
  type IdleAssetRow,
  type LowStockRow,
  type StockLedgerRow,
} from "../../lib/api";

type ReportTab =
  | "holdings-person"
  | "holdings-department"
  | "stock-ledger"
  | "low-stock"
  | "idle-assets"
  | "expiries"
  | "asset-history";

export function ReportsWorkspace({ user }: { user: AuthUser }) {
  const roles = user.roles.map((r) => r.code as string);
  const hasAny = (...allowed: string[]) =>
    allowed.some((code) => roles.includes(code));

  const canViewStock = hasAny("SA", "IT", "ST", "DH", "PR", "FN", "MG", "AU");
  const canViewIdle = hasAny("SA", "IT", "ST", "FN", "MG", "AU");

  const tabs: Array<{ id: ReportTab; label: string; visible: boolean }> = [
    { id: "holdings-person", label: "Holdings by person", visible: true },
    {
      id: "holdings-department",
      label: "Holdings by department",
      visible: true,
    },
    { id: "stock-ledger", label: "Stock ledger", visible: canViewStock },
    { id: "low-stock", label: "Low stock", visible: canViewStock },
    { id: "idle-assets", label: "Idle assets", visible: canViewIdle },
    { id: "expiries", label: "Warranty expiries", visible: true },
    { id: "asset-history", label: "Asset history", visible: true },
  ];

  const [activeTab, setActiveTab] = useState<ReportTab>("holdings-person");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [idleDays, setIdleDays] = useState(30);
  const [expiryDays, setExpiryDays] = useState(60);
  const [ledgerType, setLedgerType] = useState("");
  const [assetIdInput, setAssetIdInput] = useState("");
  const [total, setTotal] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const [groups, setGroups] = useState<HoldingGroup[]>([]);
  const [ledger, setLedger] = useState<StockLedgerRow[]>([]);
  const [lowStock, setLowStock] = useState<LowStockRow[]>([]);
  const [idleAssets, setIdleAssets] = useState<IdleAssetRow[]>([]);
  const [expiries, setExpiries] = useState<ExpiryRow[]>([]);
  const [historyResult, setHistoryResult] = useState<{
    asset: {
      id: string;
      tag: string;
      serial: string | null;
      status: string;
      itemName: string;
      categoryName: string;
      locationName: string | null;
    };
    audits: Array<{ id: string; action: string; at: string; after: unknown }>;
    allocations: Array<Record<string, unknown>>;
    components: Array<Record<string, unknown>>;
  } | null>(null);

  useEffect(() => {
    setPage(1);
  }, [activeTab, search, idleDays, expiryDays, ledgerType]);

  useEffect(() => {
    if (activeTab === "asset-history") return;
    let cancelled = false;
    setLoading(true);
    setError("");

    const load = async () => {
      if (activeTab === "holdings-person") {
        const res = await getHoldingsReport({
          groupBy: "person",
          page,
          search,
        });
        if (!cancelled && res.groupBy === "person") {
          setGroups(res.items);
          setTotal(res.total);
        }
      } else if (activeTab === "holdings-department") {
        const res = await getHoldingsReport({
          groupBy: "department",
          page,
          search,
        });
        if (!cancelled && res.groupBy === "department") {
          setGroups(res.items);
          setTotal(res.total);
        }
      } else if (activeTab === "stock-ledger") {
        const res = await getStockLedgerReport({
          page,
          search,
          type: ledgerType || undefined,
        });
        if (!cancelled) {
          setLedger(res.items);
          setTotal(res.total);
        }
      } else if (activeTab === "low-stock") {
        const res = await getLowStockReport(page, search);
        if (!cancelled) {
          setLowStock(res.items);
          setTotal(res.total);
        }
      } else if (activeTab === "idle-assets") {
        const res = await getIdleAssetsReport(idleDays, page, search);
        if (!cancelled) {
          setIdleAssets(res.items);
          setTotal(res.total);
        }
      } else if (activeTab === "expiries") {
        const res = await getExpiriesReport(expiryDays, page, search);
        if (!cancelled) {
          setExpiries(res.items);
          setTotal(res.total);
        }
      }
    };

    load()
      .catch((cause) => {
        if (!cancelled) {
          setError(
            cause instanceof ApiError
              ? cause.message
              : "Could not load the report.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, page, search, idleDays, expiryDays, ledgerType]);

  async function loadAssetHistory() {
    setError("");
    setHistoryResult(null);
    const trimmed = assetIdInput.trim();
    if (!trimmed) {
      setError("Enter an asset UUID to look up its history.");
      return;
    }
    setLoading(true);
    try {
      setHistoryResult(await getAssetHistoryReport(trimmed));
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not load asset history.",
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Reports</h1>
          <p className="mt-1 text-sm text-slate-600">
            Holdings, stock ledger, idle assets, low stock, warranties, and
            asset history.
          </p>
        </div>
        {(activeTab === "holdings-person" ||
          activeTab === "holdings-department") && (
          <a
            href={getHoldingsExportUrl(search)}
            download
            className="rounded-lg border border-blue-700 bg-white px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
          >
            Export holdings (.xlsx)
          </a>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {tabs
          .filter((tab) => tab.visible)
          .map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                activeTab === tab.id
                  ? "border-blue-700 bg-blue-50 text-blue-800"
                  : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
              }`}
            >
              {tab.label}
            </button>
          ))}
      </div>

      {activeTab !== "asset-history" && (
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <input
            aria-label="Search report"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search…"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          />
          {activeTab === "stock-ledger" && (
            <select
              aria-label="Movement type"
              value={ledgerType}
              onChange={(event) => setLedgerType(event.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">All movement types</option>
              {[
                "OPENING",
                "RECEIPT",
                "ISSUE",
                "RETURN",
                "ADJUSTMENT",
                "WRITE_OFF",
              ].map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          )}
          {activeTab === "idle-assets" && (
            <label className="text-sm text-slate-600">
              Idle for at least
              <input
                type="number"
                min={1}
                value={idleDays}
                onChange={(event) =>
                  setIdleDays(Math.max(1, Number(event.target.value) || 30))
                }
                className="mx-2 w-20 rounded border border-slate-300 bg-white px-2 py-1 text-sm"
              />
              days
            </label>
          )}
          {activeTab === "expiries" && (
            <label className="text-sm text-slate-600">
              Expiring within
              <input
                type="number"
                min={1}
                value={expiryDays}
                onChange={(event) =>
                  setExpiryDays(Math.max(1, Number(event.target.value) || 60))
                }
                className="mx-2 w-20 rounded border border-slate-300 bg-white px-2 py-1 text-sm"
              />
              days
            </label>
          )}
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      {activeTab === "asset-history" ? (
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void loadAssetHistory();
            }}
            className="flex flex-wrap gap-2"
          >
            <input
              aria-label="Asset ID"
              value={assetIdInput}
              onChange={(event) => setAssetIdInput(event.target.value)}
              placeholder="Paste asset UUID"
              className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Load history
            </button>
          </form>
          {historyResult && (
            <div className="mt-5 space-y-4">
              <div className="rounded-lg bg-slate-50 p-3 text-sm">
                <strong>{historyResult.asset.tag}</strong> ·{" "}
                {historyResult.asset.itemName} ({historyResult.asset.status}) ·{" "}
                {historyResult.asset.locationName ?? "No location"}
              </div>
              <div>
                <h2 className="mb-2 text-sm font-semibold">Audit timeline</h2>
                {historyResult.audits.length === 0 ? (
                  <p className="text-sm text-slate-500">No audit records.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 rounded border border-slate-200 text-xs">
                    {historyResult.audits.map((row) => (
                      <li key={row.id} className="p-3">
                        <span className="font-semibold">{row.action}</span> ·{" "}
                        {new Date(row.at).toLocaleString()}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          {loading ? (
            <p className="p-6 text-sm text-slate-500">Loading report…</p>
          ) : (activeTab === "holdings-person" ||
              activeTab === "holdings-department") &&
            groups.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">
              No active holdings found.
            </p>
          ) : activeTab === "holdings-person" ||
            activeTab === "holdings-department" ? (
            <div className="divide-y divide-slate-200">
              {groups.map((group) => (
                <div key={group.key} className="p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <strong className="text-sm">{group.name}</strong>
                      {group.employeeCode && (
                        <span className="ml-2 text-xs text-slate-500">
                          {group.employeeCode}
                        </span>
                      )}
                      {activeTab === "holdings-person" &&
                        group.departmentName && (
                          <span className="ml-2 text-xs text-slate-500">
                            · {group.departmentName}
                          </span>
                        )}
                    </div>
                    <span className="text-xs text-slate-600">
                      {group.assetCount} asset(s) · {group.quantityTotal} qty
                    </span>
                  </div>
                  <table className="w-full min-w-[520px] text-left text-xs">
                    <thead className="bg-slate-50 uppercase text-slate-500">
                      <tr>
                        <th className="px-3 py-2">Item / Tag</th>
                        <th className="px-3 py-2">Qty</th>
                        <th className="px-3 py-2">Issued</th>
                        <th className="px-3 py-2">Due</th>
                        <th className="px-3 py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {group.items.map((line: HoldingLine) => (
                        <tr key={line.allocationId}>
                          <td className="px-3 py-2">
                            {line.tag ? `${line.tag} · ` : ""}
                            {line.itemName}
                          </td>
                          <td className="px-3 py-2">{line.quantity}</td>
                          <td className="px-3 py-2">
                            {new Date(line.issuedAt).toLocaleDateString()}
                          </td>
                          <td className="px-3 py-2">
                            {line.dueAt
                              ? new Date(line.dueAt).toLocaleDateString()
                              : "—"}
                          </td>
                          <td className="px-3 py-2">
                            {line.overdue ? (
                              <span className="rounded bg-red-100 px-2 py-0.5 text-red-800">
                                Overdue
                              </span>
                            ) : line.acknowledgedAt ? (
                              <span className="rounded bg-green-100 px-2 py-0.5 text-green-800">
                                Acknowledged
                              </span>
                            ) : (
                              <span className="rounded bg-amber-100 px-2 py-0.5 text-amber-800">
                                Pending ack
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          ) : activeTab === "stock-ledger" ? (
            <table className="w-full min-w-[680px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">When</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Quantity</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Actor</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {ledger.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-4 py-3">
                      {new Date(row.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">{row.itemName}</td>
                    <td className="px-4 py-3">{row.locationName}</td>
                    <td className="px-4 py-3">{row.type}</td>
                    <td
                      className={`px-4 py-3 font-medium ${
                        row.quantity < 0 ? "text-red-700" : "text-green-700"
                      }`}
                    >
                      {row.quantity > 0 ? `+${row.quantity}` : row.quantity}
                    </td>
                    <td className="px-4 py-3">{row.reason ?? "—"}</td>
                    <td className="px-4 py-3">{row.actorName}</td>
                  </tr>
                ))}
                {ledger.length === 0 && (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-slate-500">
                      No stock movements found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : activeTab === "low-stock" ? (
            <table className="w-full min-w-[540px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Balance</th>
                  <th className="px-4 py-3">Reorder level</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lowStock.map((row, index) => (
                  <tr key={`${row.itemId}-${row.locationId ?? index}`}>
                    <td className="px-4 py-3 font-medium">{row.itemName}</td>
                    <td className="px-4 py-3">
                      {row.locationName ?? "No movements yet"}
                    </td>
                    <td className="px-4 py-3 font-semibold text-red-700">
                      {row.balance} {row.unit}
                    </td>
                    <td className="px-4 py-3">
                      {row.reorderLevel} {row.unit}
                    </td>
                  </tr>
                ))}
                {lowStock.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      No low-stock alerts.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : activeTab === "idle-assets" ? (
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tag</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Location</th>
                  <th className="px-4 py-3">Idle days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {idleAssets.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-3 font-medium">{row.tag}</td>
                    <td className="px-4 py-3">{row.itemName}</td>
                    <td className="px-4 py-3">{row.locationName ?? "—"}</td>
                    <td className="px-4 py-3">{row.idleDays} days</td>
                  </tr>
                ))}
                {idleAssets.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      No idle assets matching the threshold.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[600px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Tag</th>
                  <th className="px-4 py-3">Item</th>
                  <th className="px-4 py-3">Warranty end</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {expiries.map((row) => (
                  <tr key={row.id}>
                    <td className="px-4 py-3 font-medium">{row.tag}</td>
                    <td className="px-4 py-3">{row.itemName}</td>
                    <td className="px-4 py-3">
                      {row.warrantyEnd
                        ? new Date(row.warrantyEnd).toLocaleDateString()
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded px-2 py-0.5 text-xs ${
                          row.bucket === "expired" || row.bucket === "7d"
                            ? "bg-red-100 text-red-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {row.daysRemaining < 0
                          ? `Expired ${Math.abs(row.daysRemaining)}d ago`
                          : `${row.daysRemaining}d left`}
                      </span>
                    </td>
                  </tr>
                ))}
                {expiries.length === 0 && (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-slate-500">
                      No warranties expiring in this window.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>{total} total record(s)</span>
            <div className="space-x-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-50"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={page * 20 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-slate-300 px-2.5 py-1 disabled:opacity-50"
              >
                Next
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
