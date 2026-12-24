import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  changeAssetStatus,
  getAsset,
  getAssetHistory,
  listAssets,
  listItems,
  listLocations,
  saveAsset,
  saveAssetComponent,
  type AssetRow,
  type AuditRow,
  type ItemRow,
  type LocationRow,
} from "../../lib/api";

export function AssetWorkspace({ canManage = true }: { canManage?: boolean }) {
  const [assets, setAssets] = useState<AssetRow[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [locations, setLocations] = useState<LocationRow[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<AssetRow>();
  const [history, setHistory] = useState<AuditRow[]>([]);
  const [error, setError] = useState("");
  const refresh = () =>
    listAssets(search)
      .then((result) => setAssets(result.items))
      .catch(showError);
  useEffect(() => {
    if (canManage) void refresh();
  }, [search, canManage]);
  useEffect(() => {
    if (canManage) {
      listItems(1, "", true)
        .then((result) =>
          setItems(
            result.items.filter(
              (item) => item.category.trackingType === "ASSET",
            ),
          ),
        )
        .catch(showError);
      listLocations(1, "")
        .then((result) => setLocations(result.items))
        .catch(showError);
    }
  }, [canManage]);
  useEffect(() => {
    const id = window.location.pathname.match(/^\/assets\/([0-9a-f-]+)$/i)?.[1];
    if (id)
      getAsset(id)
        .then(({ asset }) => showDetail(asset))
        .catch(showError);
  }, []);
  async function showDetail(asset: AssetRow) {
    setSelected(asset);
    try {
      const result = await getAssetHistory(asset.id);
      setHistory(result.audits);
    } catch (cause) {
      showError(cause);
    }
  }
  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const data = new FormData(event.currentTarget);
    try {
      await saveAsset({
        itemId: String(data.get("itemId")),
        tag: String(data.get("tag")).toUpperCase(),
        serial: String(data.get("serial")) || null,
        locationId: String(data.get("locationId")) || null,
        cost: data.get("cost") ? Number(data.get("cost")) : null,
        purchaseDate: String(data.get("purchaseDate")) || null,
        warrantyEnd: String(data.get("warrantyEnd")) || null,
        condition: String(data.get("condition")) || null,
      });
      event.currentTarget.reset();
      await refresh();
    } catch (cause) {
      showError(cause);
    }
  }
  function showError(cause: unknown) {
    setError(
      cause instanceof ApiError
        ? cause.message
        : cause instanceof Error
          ? cause.message
          : "Could not complete the request.",
    );
  }
  return (
    <div>
      <h1 className="mb-1 text-2xl font-semibold">Asset register</h1>
      <p className="mb-5 text-sm text-slate-600">
        Register fixed assets, review their history and print labels.
      </p>
      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}
      {canManage && (
        <form
          onSubmit={register}
          className="mb-5 grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <label className="text-sm">
            Item
            <select
              required
              name="itemId"
              className="mt-1 block w-full rounded border p-2"
            >
              {items.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Asset tag
            <input
              required
              pattern="[A-Z]{3}-[0-9]{5}"
              name="tag"
              placeholder="CAT-00001"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm">
            Serial
            <input
              name="serial"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm">
            Location
            <select
              name="locationId"
              className="mt-1 block w-full rounded border p-2"
            >
              <option value="">Unassigned</option>
              {locations.map((location) => (
                <option value={location.id} key={location.id}>
                  {location.name}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Cost
            <input
              name="cost"
              type="number"
              min="0"
              step="0.01"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm">
            Purchase date
            <input
              name="purchaseDate"
              type="date"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm">
            Warranty end
            <input
              name="warrantyEnd"
              type="date"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <label className="text-sm">
            Condition
            <input
              name="condition"
              className="mt-1 block w-full rounded border p-2"
            />
          </label>
          <button className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">
            Register asset
          </button>
        </form>
      )}
      {canManage && (
        <>
          <input
            aria-label="Search assets"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search tag, serial, condition"
            className="mb-3 rounded-lg border bg-white px-3 py-2 text-sm"
          />
          <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                <tr>
                  <th className="p-3">Tag</th>
                  <th className="p-3">Item</th>
                  <th className="p-3">Serial</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {assets.map((asset) => (
                  <tr key={asset.id}>
                    <td className="p-3 font-medium">{asset.tag}</td>
                    <td className="p-3">{asset.item.name}</td>
                    <td className="p-3">{asset.serial ?? "—"}</td>
                    <td className="p-3">{asset.status}</td>
                    <td className="space-x-3 p-3">
                      <button
                        className="text-blue-700 underline"
                        onClick={() => void showDetail(asset)}
                      >
                        History
                      </button>
                      <a
                        className="text-blue-700 underline"
                        href={`/api/v1/assets/${asset.id}/qrcode`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Print label
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
      {selected && (
        <section className="mt-5 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="font-semibold">Asset · {selected.tag}</h2>
          <p className="mt-1 text-sm text-slate-600">
            {selected.item.name} · {selected.status} ·{" "}
            {selected.serial ?? "No serial"}
          </p>
          <div className="my-3 flex flex-wrap items-end gap-2">
            <label className="text-sm">
              Status
              <select
                id="asset-status"
                defaultValue={selected.status}
                className="ml-2 rounded border p-2"
              >
                {[
                  "IN_STOCK",
                  "ASSIGNED",
                  "UNDER_REPAIR",
                  "LOST",
                  "RETIRED",
                  "DISPOSED",
                ].map((status) => (
                  <option key={status}>{status}</option>
                ))}
              </select>
            </label>
            <button
              className="rounded bg-blue-700 px-3 py-2 text-sm text-white"
              onClick={() => {
                const status = (
                  document.getElementById("asset-status") as HTMLSelectElement
                ).value;
                const reason = ["LOST", "RETIRED", "DISPOSED"].includes(status)
                  ? (window.prompt("Reason for status change") ?? undefined)
                  : undefined;
                void changeAssetStatus(selected.id, {
                  status: status as "IN_STOCK",
                  reason,
                })
                  .then(() =>
                    getAsset(selected.id).then(({ asset }) =>
                      showDetail(asset),
                    ),
                  )
                  .catch(showError);
              }}
            >
              Update status
            </button>
            <button
              className="rounded border px-3 py-2 text-sm"
              onClick={() => {
                const action = window.confirm(
                  "Install component? Choose Cancel to record a removal.",
                )
                  ? "INSTALL"
                  : "REMOVE";
                const name = window.prompt("Component name");
                if (!name) return;
                void saveAssetComponent(selected.id, { action, name })
                  .then(() => showDetail(selected))
                  .catch(showError);
              }}
            >
              Record component install or removal
            </button>
          </div>
          <h3 className="mt-4 font-semibold">History</h3>
          <ol className="mt-3 space-y-2 text-sm">
            {history.map((row) => (
              <li key={row.id} className="border-t pt-2">
                {new Date(row.at).toLocaleString()} · {row.action} ·{" "}
                {JSON.stringify(row.after)}
              </li>
            ))}
          </ol>
        </section>
      )}
    </div>
  );
}
