import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  approveRequestApi,
  cancelRequestApi,
  convertRequestToPurchaseApi,
  createRequestApi,
  fulfilRequestApi,
  listItems,
  listRequests,
  rejectRequestApi,
  type AuthUser,
  type ItemRow,
  type RequestRow,
} from "../../lib/api";

type Tab = "mine" | "new" | "approvals" | "fulfilment" | "all";

export function RequestsWorkspace({ user }: { user: AuthUser }) {
  const roles = user.roles.map((r) => r.code as string);
  const canApprove = roles.some((r) => ["SA", "DH", "MG", "FN"].includes(r));
  const canFulfil = roles.some((r) => ["SA", "IT", "ST"].includes(r));
  const canViewAll = roles.some((r) =>
    ["SA", "IT", "ST", "HR", "PR", "FN", "MG", "AU"].includes(r),
  );

  const [tab, setTab] = useState<Tab>("mine");
  const [requests, setRequests] = useState<RequestRow[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [selectedItemId, setSelectedItemId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState("");
  const [search, setSearch] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = async (activeTab: Tab = tab) => {
    if (activeTab === "new") return;
    setLoading(true);
    try {
      const result = await listRequests(activeTab, 1, search);
      setRequests(result.items);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not load requests.",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setError("");
    void refresh(tab);
  }, [tab, search]);

  useEffect(() => {
    listItems(1, "", true)
      .then((res) => {
        setItems(res.items);
        if (res.items[0]) setSelectedItemId(res.items[0].id);
      })
      .catch(() => {});
  }, []);

  async function submitNew(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      const result = await createRequestApi({
        reason,
        lines: [{ itemId: selectedItemId, quantity }],
      });
      setNotice(
        `Request ${result.request.number} submitted to ${result.request.assignedApproverRole ?? "approver"}.`,
      );
      setReason("");
      setQuantity(1);
      setTab("mine");
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not submit request.",
      );
    }
  }

  async function runAction(
    action: () => Promise<unknown>,
    successMessage: string,
  ) {
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(successMessage);
      await refresh(tab);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Action could not complete.",
      );
    }
  }

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold">Requests &amp; approvals</h1>
        <p className="mt-1 text-sm text-slate-600">
          Submit item requests, review approvals with live stock availability,
          and fulfil approved requests.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <TabButton active={tab === "mine"} onClick={() => setTab("mine")}>
          My requests
        </TabButton>
        <TabButton active={tab === "new"} onClick={() => setTab("new")}>
          New request
        </TabButton>
        {canApprove && (
          <TabButton
            active={tab === "approvals"}
            onClick={() => setTab("approvals")}
          >
            Approvals inbox
          </TabButton>
        )}
        {canFulfil && (
          <TabButton
            active={tab === "fulfilment"}
            onClick={() => setTab("fulfilment")}
          >
            Fulfilment queue
          </TabButton>
        )}
        {canViewAll && (
          <TabButton active={tab === "all"} onClick={() => setTab("all")}>
            All requests
          </TabButton>
        )}
      </div>

      {notice && (
        <p
          role="status"
          className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800"
        >
          {notice}
        </p>
      )}
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      {tab === "new" ? (
        <form
          onSubmit={submitNew}
          className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-5"
        >
          <label className="block text-sm font-medium">
            Item
            <select
              required
              value={selectedItemId}
              onChange={(event) => setSelectedItemId(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal"
            >
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.category.name})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Quantity
            <input
              type="number"
              required
              min={1}
              value={quantity}
              onChange={(event) =>
                setQuantity(Math.max(1, Number(event.target.value) || 1))
              }
              className="mt-1 block w-32 rounded-lg border border-slate-300 p-2 text-sm font-normal"
            />
          </label>
          <label className="block text-sm font-medium">
            Reason
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Why do you need this item?"
              className="mt-1 block w-full rounded-lg border border-slate-300 p-2 text-sm font-normal"
            />
          </label>
          <button
            type="submit"
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Submit request
          </button>
        </form>
      ) : (
        <>
          <div className="mb-3">
            <input
              aria-label="Search requests"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search number, item, reason, requester"
              className="w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            />
          </div>
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            {loading ? (
              <p className="p-6 text-sm text-slate-500">Loading requests…</p>
            ) : requests.length === 0 ? (
              <p className="p-6 text-sm text-slate-500">No requests found.</p>
            ) : (
              <div className="divide-y divide-slate-200">
                {requests.map((req) => (
                  <div key={req.id} className="p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold">
                          {req.number}{" "}
                          <span className="ml-2 rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                            {req.status}
                          </span>
                          {req.sourceTag && (
                            <span className="ml-1 rounded bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                              {req.sourceTag}
                            </span>
                          )}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {req.requester.name} ({req.requester.employeeCode})
                          {req.department ? ` · ${req.department.name}` : ""} ·{" "}
                          {new Date(req.createdAt).toLocaleString()}
                        </p>
                        <p className="mt-1 text-sm text-slate-700">
                          {req.reason}
                        </p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {tab === "approvals" && req.status === "SUBMITTED" && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () => approveRequestApi(req.id),
                                  `Approved ${req.number}.`,
                                )
                              }
                              className="rounded bg-green-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-green-800"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const comment = window.prompt(
                                  `Reason for rejecting ${req.number}:`,
                                );
                                if (!comment?.trim()) return;
                                void runAction(
                                  () => rejectRequestApi(req.id, comment),
                                  `Rejected ${req.number}.`,
                                );
                              }}
                              className="rounded bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800"
                            >
                              Reject
                            </button>
                          </>
                        )}
                        {tab === "fulfilment" && req.status === "APPROVED" && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () => fulfilRequestApi(req.id),
                                  `Fulfilled ${req.number}.`,
                                )
                              }
                              className="rounded bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                            >
                              Fulfil from stock
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () => convertRequestToPurchaseApi(req.id),
                                  `Converted ${req.number} to a purchase request.`,
                                )
                              }
                              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium hover:bg-slate-50"
                            >
                              Convert to purchase
                            </button>
                          </>
                        )}
                        {(tab === "mine" || roles.includes("SA")) &&
                          [
                            "SUBMITTED",
                            "APPROVED",
                            "AWAITING_PURCHASE",
                          ].includes(req.status) && (
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () => cancelRequestApi(req.id),
                                  `Cancelled ${req.number}.`,
                                )
                              }
                              className="rounded border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                            >
                              Cancel
                            </button>
                          )}
                      </div>
                    </div>
                    <table className="mt-3 w-full min-w-[460px] text-left text-xs">
                      <thead className="bg-slate-50 uppercase text-slate-500">
                        <tr>
                          <th className="px-3 py-1.5">Item</th>
                          <th className="px-3 py-1.5">Requested</th>
                          <th className="px-3 py-1.5">Fulfilled</th>
                          <th className="px-3 py-1.5">Available stock</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {req.lines.map((line) => (
                          <tr key={line.id}>
                            <td className="px-3 py-1.5">
                              {line.item.name} ({line.item.unit})
                            </td>
                            <td className="px-3 py-1.5">{line.quantity}</td>
                            <td className="px-3 py-1.5">
                              {line.fulfilledQuantity}
                            </td>
                            <td
                              className={`px-3 py-1.5 font-semibold ${
                                line.availableStock <
                                line.quantity - line.fulfilledQuantity
                                  ? "text-red-700"
                                  : "text-green-700"
                              }`}
                            >
                              {line.availableStock}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

function TabButton({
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
      type="button"
      onClick={onClick}
      className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
        active
          ? "border-blue-700 bg-blue-50 text-blue-800"
          : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}
