import { useEffect, useState } from "react";
import { acknowledgeAllocation, ApiError, listMyItems, type MyAllocation } from "../../lib/api";

export function MyItems() {
  const [items, setItems] = useState<MyAllocation[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    listMyItems().then((result) => setItems(result.items)).catch((cause: unknown) =>
      setError(cause instanceof ApiError ? cause.message : "Could not load your items."),
    );
  }, []);
  return <section>
    <h1 className="mb-1 text-2xl font-semibold">My items</h1>
    <p className="mb-5 text-sm text-slate-600">Assets and quantities currently assigned to you, with return dates.</p>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[620px] text-left text-sm">
        <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Item</th><th className="p-3">Issued</th><th className="p-3">Due</th><th className="p-3">Status</th><th className="p-3">Action</th></tr></thead>
        <tbody className="divide-y divide-slate-100">{items.map((item) => {
          const overdue = !item.returnedAt && item.dueAt && new Date(item.dueAt).getTime() < Date.now();
          return <tr key={item.id}><td className="p-3">{item.asset ? `${item.asset.tag} · ${item.asset.item?.name ?? "Asset"}` : `${item.item?.name ?? "Item"} · quantity ${item.quantity}`}</td><td className="p-3">{new Date(item.issuedAt).toLocaleDateString()}</td><td className={`p-3 ${overdue ? "font-semibold text-red-700" : ""}`}>{item.dueAt ? new Date(item.dueAt).toLocaleDateString() : "—"}{overdue ? " · overdue" : ""}</td><td className="p-3">{item.returnedAt ? "Returned" : item.acknowledgedAt ? "Assigned" : "Awaiting acknowledgement"}</td><td className="p-3">{!item.acknowledgedAt && !item.returnedAt && <button className="text-blue-700 underline" onClick={() => acknowledgeAllocation(item.id).then(() => listMyItems().then((result) => setItems(result.items))).catch((cause: unknown) => setError(cause instanceof ApiError ? cause.message : "Could not acknowledge receipt."))}>Acknowledge</button>}</td></tr>;
        })}</tbody>
      </table>
      {!items.length && !error && <p className="p-6 text-center text-sm text-slate-500">No assigned items.</p>}
    </div>
  </section>;
}
