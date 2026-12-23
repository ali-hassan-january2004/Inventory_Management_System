import { useEffect, useState, type FormEvent } from "react";
import { acknowledgeAllocation, approveAllocationLoss, ApiError, issueAllocation, listAllocations, listAssets, listDepartments, listItems, listPeople, reportAllocationLoss, returnAllocation, transferAllocation, type AllocationRow, type AssetRow, type DepartmentRow, type ItemRow, type PersonRow } from "../../lib/api";

export function AllocationWorkspace() {
  const [allocations, setAllocations] = useState<AllocationRow[]>([]);
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [error, setError] = useState("");
  const refresh = () => listAllocations().then((result) => setAllocations(result.items)).catch(fail);
  useEffect(() => {
    void refresh(); listAssets().then((result) => setAssets(result.items.filter((asset) => asset.status === "IN_STOCK"))).catch(fail);
    listItems(1, "", true).then((result) => setItems(result.items.filter((item) => item.category.trackingType === "QUANTITY"))).catch(fail);
    listPeople(1, "", "ACTIVE").then((result) => setPeople(result.items)).catch(fail);
    listDepartments().then((result) => setDepartments(result.items)).catch(fail);
  }, []);
  function fail(cause: unknown) { setError(cause instanceof ApiError ? cause.message : cause instanceof Error ? cause.message : "Could not complete the request."); }
  async function issue(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); const form = event.currentTarget; const data = new FormData(form);
    try {
      const assetId = String(data.get("assetId")); const itemId = String(data.get("itemId"));
      await issueAllocation({ ...(assetId ? { assetId } : { itemId, quantity: Number(data.get("quantity")) }), ...(String(data.get("personId")) ? { personId: String(data.get("personId")) } : { departmentId: String(data.get("departmentId")) }), dueAt: String(data.get("dueAt")) ? new Date(String(data.get("dueAt"))).toISOString() : undefined });
      form.reset(); await refresh();
    } catch (cause) { fail(cause); }
  }
  async function action(run: () => Promise<unknown>) { setError(""); try { await run(); await refresh(); } catch (cause) { fail(cause); } }
  return <div><h1 className="mb-1 text-2xl font-semibold">Issue and return</h1><p className="mb-5 text-sm text-slate-600">Assign tracked assets or quantities, record returns, transfers and loss reports.</p>
    {error && <p role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    <form onSubmit={issue} className="mb-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm">Asset<select name="assetId" className="mt-1 block w-full rounded border p-2"><option value="">Choose asset or bulk item below</option>{assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.tag} · {asset.item.name}</option>)}</select></label>
      <label className="text-sm">Bulk item<select name="itemId" className="mt-1 block w-full rounded border p-2"><option value="">None</option>{items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="text-sm">Quantity<input name="quantity" type="number" min="1" defaultValue="1" className="mt-1 block w-full rounded border p-2" /></label>
      <label className="text-sm">Person<select name="personId" className="mt-1 block w-full rounded border p-2"><option value="">Choose department below</option>{people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
      <label className="text-sm">Department<select name="departmentId" className="mt-1 block w-full rounded border p-2"><option value="">None</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>
      <label className="text-sm">Expected return<input name="dueAt" type="date" className="mt-1 block w-full rounded border p-2" /></label>
      <button className="self-end rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Issue</button>
    </form>
    <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full min-w-[780px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="p-3">Item</th><th className="p-3">Holder</th><th className="p-3">Due</th><th className="p-3">Acknowledgement</th><th className="p-3">Actions</th></tr></thead><tbody className="divide-y divide-slate-100">{allocations.map((row) => <tr key={row.id}><td className="p-3">{row.asset ? `${row.asset.tag} · ${row.asset.item?.name ?? "Asset"}` : `${row.item?.name ?? "Item"} × ${row.quantity - (row.returnedQuantity ?? 0)}`}</td><td className="p-3">{row.personId ? people.find((person) => person.id === row.personId)?.name ?? "Person" : departments.find((department) => department.id === row.departmentId)?.name ?? "Department"}</td><td className="p-3">{row.dueAt ? new Date(row.dueAt).toLocaleDateString() : "—"}</td><td className="p-3">{row.acknowledgedAt ? "Received" : "Pending"}</td><td className="space-x-2 p-3"><button className="text-blue-700 underline" onClick={() => { const signature = window.prompt("Holder acknowledgement; leave blank if the holder is signed in"); void action(() => acknowledgeAllocation(row.id, signature || undefined)); }}>Acknowledge</button><button className="text-blue-700 underline" onClick={() => { const condition = window.prompt("Return condition"); if (condition) void action(() => returnAllocation(row.id, condition)); }}>Return</button><button className="text-blue-700 underline" onClick={() => { const notes = window.prompt("Loss or damage details"); if (notes) void action(() => reportAllocationLoss(row.id, notes)); }}>Report loss</button><button className="text-blue-700 underline" onClick={() => void action(() => approveAllocationLoss(row.id))}>Approve loss</button>{row.assetId && <button className="text-blue-700 underline" onClick={() => { const target = window.prompt("Enter receiving employee code"); const person = people.find((entry) => entry.employeeCode === target); if (person) void action(() => transferAllocation(row.id, { toPersonId: person.id })); }}>Transfer</button>}</td></tr>)}</tbody></table>{allocations.length === 0 && <p className="p-5 text-sm text-slate-500">No active allocations.</p>}</section>
  </div>;
}
