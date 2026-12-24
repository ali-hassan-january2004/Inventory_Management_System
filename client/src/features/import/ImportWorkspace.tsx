import { useMemo, useState, type FormEvent } from "react";
import {
  ApiError,
  getImportTemplateUrl,
  ImportValidationError,
  uploadImportExcel,
  type AuthUser,
  type ImportType,
  type RowError,
} from "../../lib/api";

const IMPORT_OPTIONS: Array<{
  type: ImportType;
  label: string;
  description: string;
  roles: string[];
}> = [
  {
    type: "people",
    label: "People",
    description:
      "Import employees, interns, contractors, and support staff. Departments referenced in the sheet must already exist.",
    roles: ["SA", "HR"],
  },
  {
    type: "items",
    label: "Items",
    description:
      "Import catalogue items. Category codes must already exist and match your role permissions.",
    roles: ["SA", "IT", "ST"],
  },
  {
    type: "assets",
    label: "Assets",
    description:
      "Import fixed asset units with unique CAT-00001 tags, serial numbers, purchase dates, warranty dates, and locations.",
    roles: ["SA", "IT", "ST"],
  },
  {
    type: "opening_stock",
    label: "Opening stock",
    description:
      "Import initial quantities for quantity-tracked items at existing locations. Creates OPENING stock movements atomically.",
    roles: ["SA", "IT", "ST"],
  },
];

export function ImportWorkspace({ user }: { user: AuthUser }) {
  const userRoles = user.roles.map((r) => r.code as string);
  const availableOptions = useMemo(
    () =>
      IMPORT_OPTIONS.filter((option) =>
        option.roles.some((role) => userRoles.includes(role)),
      ),
    [userRoles],
  );
  const [selectedType, setSelectedType] = useState<ImportType>(
    availableOptions[0]?.type ?? "assets",
  );
  const [file, setFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [rowErrors, setRowErrors] = useState<RowError[]>([]);

  const activeOption = availableOptions.find((o) => o.type === selectedType);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice("");
    setError("");
    setRowErrors([]);
    if (!file) {
      setError("Choose an Excel (.xlsx) file to upload.");
      return;
    }

    setSubmitting(true);
    try {
      const result = await uploadImportExcel(selectedType, file);
      setNotice(
        `Successfully imported ${result.importedCount} ${selectedType.replace("_", " ")} row(s).`,
      );
      setFile(null);
      event.currentTarget.reset();
    } catch (cause) {
      if (cause instanceof ImportValidationError) {
        setError(cause.message);
        setRowErrors(cause.rowErrors);
      } else if (cause instanceof ApiError) {
        setError(cause.message);
      } else {
        setError("Could not upload the Excel file.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (availableOptions.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold">Data import</h1>
        <p className="mt-2 text-sm text-slate-600">
          Your role does not have permission to import records.
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold">Data import</h1>
        <p className="mt-1 text-sm text-slate-600">
          Download an Excel template, fill in your rows, and upload it. Every
          row is validated first — if any row fails, nothing is saved.
        </p>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="mb-5 flex flex-wrap gap-2">
          {availableOptions.map((option) => (
            <button
              key={option.type}
              type="button"
              onClick={() => {
                setSelectedType(option.type);
                setError("");
                setNotice("");
                setRowErrors([]);
              }}
              className={`rounded-lg border px-4 py-2 text-sm font-medium ${
                selectedType === option.type
                  ? "border-blue-700 bg-blue-50 text-blue-800"
                  : "border-slate-300 text-slate-700 hover:bg-slate-50"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>

        {activeOption && (
          <div className="mb-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
            <p>{activeOption.description}</p>
            <a
              href={getImportTemplateUrl(activeOption.type)}
              download
              className="mt-3 inline-block rounded-lg border border-blue-700 px-3 py-1.5 font-medium text-blue-700 hover:bg-blue-50"
            >
              Download {activeOption.label} template (.xlsx)
            </a>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <label className="block text-sm font-medium">
            Excel workbook (.xlsx, max 5 MB)
            <input
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              className="mt-2 block w-full max-w-md rounded-lg border border-slate-300 bg-white p-2 text-sm font-normal"
            />
          </label>
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
          >
            {submitting ? "Validating and importing…" : "Validate and import"}
          </button>
        </form>

        {notice && (
          <p
            role="status"
            className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800"
          >
            {notice}
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
          >
            <p className="font-medium">{error}</p>
            {rowErrors.length > 0 && (
              <div className="mt-3 overflow-x-auto rounded border border-red-200 bg-white">
                <table className="w-full text-left text-xs text-slate-800">
                  <thead className="bg-red-100 text-red-900">
                    <tr>
                      <th className="px-3 py-2">Excel row</th>
                      <th className="px-3 py-2">Issues</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-red-100">
                    {rowErrors.map((row) => (
                      <tr key={row.row}>
                        <td className="whitespace-nowrap px-3 py-2 font-semibold">
                          Row {row.row}
                        </td>
                        <td className="px-3 py-2">{row.errors.join(" · ")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
