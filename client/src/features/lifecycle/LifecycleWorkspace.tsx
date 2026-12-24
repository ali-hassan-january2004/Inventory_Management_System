import { useEffect, useState, type FormEvent } from "react";
import {
  ApiError,
  completeClearanceApi,
  createKitApi,
  getClearanceApi,
  getClearancePdfUrl,
  listItems,
  listKits,
  listPeople,
  onboardPersonApi,
  startExitApi,
  type AuthUser,
  type ClearanceDetails,
  type DesignationKitRow,
  type ItemRow,
  type PersonRow,
} from "../../lib/api";

export function LifecycleWorkspace({ user }: { user: AuthUser }) {
  const canManageHr = user.roles.some((r) => ["SA", "HR"].includes(r.code));
  const [tab, setTab] = useState<"kits" | "onboarding" | "exit">("exit");
  const [kits, setKits] = useState<DesignationKitRow[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [items, setItems] = useState<ItemRow[]>([]);
  const [selectedPersonId, setSelectedPersonId] = useState("");
  const [selectedKitId, setSelectedKitId] = useState("");
  const [exitDate, setExitDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [clearance, setClearance] = useState<ClearanceDetails | null>(null);
  const [kitDesignation, setKitDesignation] = useState("");
  const [kitItemId, setKitItemId] = useState("");
  const [kitQty, setKitQty] = useState(1);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshLists = async () => {
    try {
      const [kitRes, peopleRes, itemRes] = await Promise.all([
        listKits(),
        listPeople(1, ""),
        listItems(1, "", true),
      ]);
      setKits(kitRes.items);
      setPeople(peopleRes.items);
      setItems(itemRes.items);
      if (!selectedPersonId && peopleRes.items[0]) {
        setSelectedPersonId(peopleRes.items[0].id);
      }
      if (!kitItemId && itemRes.items[0]) {
        setKitItemId(itemRes.items[0].id);
      }
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not load lifecycle records.",
      );
    }
  };

  useEffect(() => {
    void refreshLists();
  }, []);

  const loadClearance = async (personId: string) => {
    if (!personId) return;
    setError("");
    try {
      setClearance(await getClearanceApi(personId));
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not load clearance checklist.",
      );
    }
  };

  async function handleCreateKit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    try {
      await createKitApi({
        designation: kitDesignation,
        lines: [{ itemId: kitItemId, quantity: kitQty }],
      });
      setKitDesignation("");
      setKitQty(1);
      setNotice("Designation kit created.");
      await refreshLists();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not create kit.",
      );
    }
  }

  async function handleOnboard() {
    setError("");
    setNotice("");
    try {
      const res = await onboardPersonApi(
        selectedPersonId,
        selectedKitId || undefined,
      );
      setNotice(
        `Created onboarding fulfilment request ${res.request.number} from kit '${res.kit.designation}'.`,
      );
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not start onboarding.",
      );
    }
  }

  async function handleStartExit() {
    setError("");
    setNotice("");
    try {
      await startExitApi(selectedPersonId, exitDate);
      setNotice(`Exit clearance scheduled for ${exitDate}.`);
      await loadClearance(selectedPersonId);
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not start exit.",
      );
    }
  }

  async function handleCompleteClearance() {
    setError("");
    setNotice("");
    try {
      await completeClearanceApi(selectedPersonId);
      setNotice("Exit clearance completed and login disabled.");
      await loadClearance(selectedPersonId);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not complete clearance.",
      );
    }
  }

  return (
    <div>
      <div className="mb-5">
        <h1 className="text-2xl font-semibold">Onboarding &amp; exit</h1>
        <p className="mt-1 text-sm text-slate-600">
          Manage designation kits, create onboarding fulfilment tasks, track
          exit clearance checklists, and export clearance PDFs.
        </p>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {(
          [
            ["exit", "Exit & clearance"],
            ["onboarding", "Onboarding"],
            ["kits", "Designation kits"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setTab(id);
              setError("");
              setNotice("");
            }}
            className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
              tab === id
                ? "border-blue-700 bg-blue-50 text-blue-800"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            {label}
          </button>
        ))}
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

      {tab === "kits" && (
        <div className="space-y-4">
          {canManageHr && (
            <form
              onSubmit={handleCreateKit}
              className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-4"
            >
              <label className="text-sm font-medium">
                Designation
                <input
                  required
                  value={kitDesignation}
                  onChange={(event) => setKitDesignation(event.target.value)}
                  placeholder="Software Engineer"
                  className="mt-1 block w-full rounded border border-slate-300 p-2 text-sm font-normal"
                />
              </label>
              <label className="text-sm font-medium">
                Item
                <select
                  required
                  value={kitItemId}
                  onChange={(event) => setKitItemId(event.target.value)}
                  className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm font-normal"
                >
                  {items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-sm font-medium">
                Quantity
                <input
                  type="number"
                  min={1}
                  required
                  value={kitQty}
                  onChange={(event) =>
                    setKitQty(Math.max(1, Number(event.target.value) || 1))
                  }
                  className="mt-1 block w-full rounded border border-slate-300 p-2 text-sm font-normal"
                />
              </label>
              <div className="flex items-end">
                <button
                  type="submit"
                  className="w-full rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Save kit
                </button>
              </div>
            </form>
          )}
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            {kits.length === 0 ? (
              <p className="text-sm text-slate-500">
                No designation kits defined yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {kits.map((kit) => (
                  <div key={kit.id} className="py-3">
                    <strong className="text-sm">{kit.designation}</strong>
                    <ul className="mt-1 list-disc pl-5 text-xs text-slate-600">
                      {kit.lines.map((line) => (
                        <li key={line.id}>
                          {line.item.name} × {line.quantity} {line.item.unit}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "onboarding" && (
        <section className="max-w-xl space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <label className="block text-sm font-medium">
            Person
            <select
              value={selectedPersonId}
              onChange={(event) => setSelectedPersonId(event.target.value)}
              className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm font-normal"
            >
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.employeeCode})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm font-medium">
            Kit (optional — defaults to person&apos;s designation)
            <select
              value={selectedKitId}
              onChange={(event) => setSelectedKitId(event.target.value)}
              className="mt-1 block w-full rounded border border-slate-300 bg-white p-2 text-sm font-normal"
            >
              <option value="">Auto-match by designation</option>
              {kits.map((kit) => (
                <option key={kit.id} value={kit.id}>
                  {kit.designation}
                </option>
              ))}
            </select>
          </label>
          {canManageHr && (
            <button
              type="button"
              onClick={() => void handleOnboard()}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Create onboarding tasks
            </button>
          )}
        </section>
      )}

      {tab === "exit" && (
        <div className="space-y-4">
          <section className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
            <label className="text-sm font-medium">
              Employee
              <select
                value={selectedPersonId}
                onChange={(event) => setSelectedPersonId(event.target.value)}
                className="mt-1 block min-w-[240px] rounded border border-slate-300 bg-white p-2 text-sm font-normal"
              >
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.employeeCode})
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              onClick={() => void loadClearance(selectedPersonId)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50"
            >
              Check clearance
            </button>
            {canManageHr && (
              <>
                <label className="text-sm font-medium">
                  Exit date
                  <input
                    type="date"
                    value={exitDate}
                    onChange={(event) => setExitDate(event.target.value)}
                    className="mt-1 block rounded border border-slate-300 p-2 text-sm font-normal"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void handleStartExit()}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                >
                  Start / update exit
                </button>
              </>
            )}
          </section>

          {clearance && (
            <section className="rounded-xl border border-slate-200 bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold">
                    {clearance.person.name} ({clearance.person.employeeCode})
                  </h2>
                  <p className="text-sm text-slate-600">
                    Clearance:{" "}
                    <strong>
                      {clearance.clearance?.status ?? "NOT STARTED"}
                    </strong>{" "}
                    · User login: {clearance.person.userStatus ?? "No login"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={getClearancePdfUrl(clearance.person.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-blue-700 px-3 py-2 text-sm font-medium text-blue-700 hover:bg-blue-50"
                  >
                    Download clearance PDF
                  </a>
                  {canManageHr &&
                    clearance.clearance &&
                    clearance.clearance.status !== "COMPLETED" && (
                      <button
                        type="button"
                        disabled={!clearance.canComplete}
                        onClick={() => void handleCompleteClearance()}
                        className="rounded-lg bg-green-700 px-4 py-2 text-sm font-semibold text-white hover:bg-green-800 disabled:opacity-50"
                      >
                        Complete clearance
                      </button>
                    )}
                </div>
              </div>

              <div className="mt-4">
                <h3 className="text-sm font-semibold">
                  Unresolved items (
                  {clearance.unresolvedAssets.length +
                    clearance.unresolvedQuantities.length}
                  )
                </h3>
                {clearance.canComplete ? (
                  <p className="mt-1 text-sm text-green-700">
                    All held assets and returnable quantities are resolved.
                  </p>
                ) : (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-red-700">
                    {clearance.unresolvedAssets.map((a) => (
                      <li key={a.allocationId}>
                        {a.tag} · {a.itemName} ({a.status})
                      </li>
                    ))}
                    {clearance.unresolvedQuantities.map((q) => (
                      <li key={q.allocationId}>
                        {q.itemName} × {q.quantity} ({q.status})
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="mt-4">
                <h3 className="text-sm font-semibold">Resolved history</h3>
                {clearance.resolvedItems.length === 0 ? (
                  <p className="mt-1 text-sm text-slate-500">
                    No resolved items recorded.
                  </p>
                ) : (
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-600">
                    {clearance.resolvedItems.map((item) => (
                      <li key={item.allocationId}>
                        {item.label} × {item.quantity} — {item.resolution}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
