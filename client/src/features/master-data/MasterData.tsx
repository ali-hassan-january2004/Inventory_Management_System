import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { RoleCode } from "@ims/shared";
import {
  ApiError,
  listCategories,
  listDepartments,
  listItems,
  listLocations,
  listPeople,
  saveCategory,
  saveDepartment,
  saveItem,
  saveLocation,
  savePerson,
  setCategoryActive,
  setItemActive,
  uploadItemPhoto,
  type CategoryInput,
  type CategoryRow,
  type DepartmentInput,
  type DepartmentRow,
  type ItemInput,
  type ItemRow,
  type LocationInput,
  type LocationRow,
  type PersonInput,
  type PersonRow,
} from "../../lib/api";
import type { AuthUser } from "../../lib/api";

type Resource = "departments" | "people" | "locations" | "categories" | "items";

export function MasterData({ user }: { user: AuthUser }) {
  const roles = user.roles.map((role) => role.code);
  const canManagePeople = roles.includes("SA") || roles.includes("HR");
  const canManageLocations = roles.some((role) =>
    ["SA", "IT", "ST"].includes(role),
  );
  const canSeePeople = roles.some((role) =>
    ["SA", "HR", "IT", "ST", "DH", "FN", "MG", "AU"].includes(role),
  );
  const canSeeCatalogue = roles.some((role) =>
    ["SA", "IT", "ST", "DH", "PR", "FN", "MG", "EM", "AU"].includes(role),
  );
  const tabs: Array<{ id: Resource; label: string }> = [
    ...(canSeePeople
      ? [
          { id: "departments" as const, label: "Departments" },
          { id: "people" as const, label: "People" },
        ]
      : []),
    { id: "locations", label: "Locations" },
    ...(canSeeCatalogue
      ? [
          { id: "categories" as const, label: "Categories" },
          { id: "items" as const, label: "Items" },
        ]
      : []),
  ];
  const [active, setActive] = useState<Resource>(tabs[0]?.id ?? "locations");
  return (
    <section>
      <div className="mb-5">
        <p className="text-sm font-medium text-blue-700">Master data</p>
        <h1 className="mt-1 text-2xl font-semibold">
          Organization and catalogue
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Maintain the people, places, and items used throughout IMS.
        </p>
      </div>
      <div
        className="mb-5 flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1"
        role="tablist"
        aria-label="Master data sections"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={active === tab.id}
            className={`whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ${active === tab.id ? "bg-blue-700 text-white" : "text-slate-600 hover:bg-slate-50"}`}
            onClick={() => setActive(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {active === "departments" && <Departments canManage={canManagePeople} />}
      {active === "people" && <People canManage={canManagePeople} />}
      {active === "locations" && <Locations canManage={canManageLocations} />}
      {active === "categories" && <Categories roles={roles} />}
      {active === "items" && <Items roles={roles} />}
    </section>
  );
}

function Departments({ canManage }: { canManage: boolean }) {
  const [items, setItems] = useState<DepartmentRow[]>([]);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [editing, setEditing] = useState<DepartmentRow>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      setItems((await listDepartments(1, search)).items);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  useEffect(() => {
    void refresh();
  }, [search]);
  useEffect(() => {
    listPeople(1, "", "ACTIVE")
      .then((result) => setPeople(result.items))
      .catch(() => undefined);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: DepartmentInput = {
      name: String(data.get("name")),
      headPersonId: String(data.get("headPersonId") || "") || null,
    };
    try {
      await saveDepartment(input, editing?.id);
      setMessage(editing ? "Department updated." : "Department created.");
      setEditing(undefined);
      form.reset();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  return (
    <>
      <Feedback message={message} error={error} />
      {canManage && (
        <FormCard
          key={editing?.id ?? "new-department"}
          title={editing ? "Edit department" : "Add department"}
          onSubmit={submit}
          onCancel={editing ? () => setEditing(undefined) : undefined}
        >
          <Input
            name="name"
            label="Department name"
            required
            defaultValue={editing?.name ?? ""}
          />
          <Select
            name="headPersonId"
            label="Department head"
            defaultValue={editing?.headPersonId ?? ""}
            options={[
              { value: "", label: "No head assigned" },
              ...people.map((person) => ({
                value: person.id,
                label: `${person.name} · ${person.employeeCode}`,
              })),
            ]}
          />
        </FormCard>
      )}
      <DataList
        title="Departments"
        search={search}
        onSearch={setSearch}
        columns={[
          {
            label: "Department",
            render: (row: DepartmentRow) => (
              <>
                <strong>{row.name}</strong>
                <small className="block text-slate-500">
                  {row._count?.people ?? 0} people ·{" "}
                  {row._count?.locations ?? 0} locations
                </small>
              </>
            ),
          },
          {
            label: "Head",
            render: (row: DepartmentRow) =>
              row.head
                ? `${row.head.name} · ${row.head.employeeCode}`
                : "Not assigned",
          },
          ...(canManage
            ? [
                {
                  label: "",
                  render: (row: DepartmentRow) => (
                    <button
                      className="text-blue-700 hover:underline"
                      onClick={() => setEditing(row)}
                    >
                      Edit
                    </button>
                  ),
                },
              ]
            : []),
        ]}
        rows={items}
        empty="No departments found."
      />
    </>
  );
}

function People({ canManage }: { canManage: boolean }) {
  const [items, setItems] = useState<PersonRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [editing, setEditing] = useState<PersonRow>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      setItems((await listPeople(1, search)).items);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  useEffect(() => {
    void refresh();
  }, [search]);
  useEffect(() => {
    listDepartments()
      .then((result) => setDepartments(result.items))
      .catch(() => undefined);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: PersonInput = {
      employeeCode: String(data.get("employeeCode")),
      name: String(data.get("name")),
      departmentId: String(data.get("departmentId") || "") || null,
      designation: String(data.get("designation") || "") || null,
      type: String(data.get("type")) as PersonInput["type"],
      status: String(data.get("status")) as PersonInput["status"],
      joinDate: String(data.get("joinDate") || "") || null,
      endDate: String(data.get("endDate") || "") || null,
    };
    try {
      await savePerson(input, editing?.id);
      setMessage(editing ? "Person updated." : "Person added.");
      setEditing(undefined);
      form.reset();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  return (
    <>
      <Feedback message={message} error={error} />
      {canManage && (
        <FormCard
          key={editing?.id ?? "new-person"}
          title={editing ? "Edit person" : "Add person"}
          onSubmit={submit}
          onCancel={editing ? () => setEditing(undefined) : undefined}
        >
          <Input
            name="employeeCode"
            label="Employee code"
            required
            defaultValue={editing?.employeeCode ?? ""}
          />
          <Input
            name="name"
            label="Full name"
            required
            defaultValue={editing?.name ?? ""}
          />
          <Select
            name="departmentId"
            label="Department"
            defaultValue={editing?.departmentId ?? ""}
            options={[
              { value: "", label: "No department" },
              ...departments.map((dept) => ({
                value: dept.id,
                label: dept.name,
              })),
            ]}
          />
          <Input
            name="designation"
            label="Designation"
            defaultValue={editing?.designation ?? ""}
          />
          <Select
            name="type"
            label="Person type"
            defaultValue={editing?.type ?? "EMPLOYEE"}
            options={[
              { value: "EMPLOYEE", label: "Employee" },
              { value: "INTERN", label: "Intern" },
              { value: "CONTRACTOR", label: "Contractor" },
              { value: "SUPPORT", label: "Support" },
            ]}
          />
          <Select
            name="status"
            label="Status"
            defaultValue={editing?.status ?? "ACTIVE"}
            options={[
              { value: "ACTIVE", label: "Active" },
              { value: "INACTIVE", label: "Inactive" },
            ]}
          />
          <Input
            name="joinDate"
            label="Joining date"
            type="date"
            defaultValue={editing?.joinDate?.slice(0, 10) ?? ""}
          />
          <Input
            name="endDate"
            label="End date"
            type="date"
            defaultValue={editing?.endDate?.slice(0, 10) ?? ""}
          />
        </FormCard>
      )}
      <DataList
        title="People"
        search={search}
        onSearch={setSearch}
        columns={[
          {
            label: "Person",
            render: (row: PersonRow) => (
              <>
                <strong>{row.name}</strong>
                <small className="block text-slate-500">
                  {row.employeeCode}
                  {row.user ? ` · ${row.user.email}` : " · no login"}
                </small>
              </>
            ),
          },
          {
            label: "Department",
            render: (row: PersonRow) => row.department?.name ?? "—",
          },
          {
            label: "Designation",
            render: (row: PersonRow) => row.designation ?? "—",
          },
          {
            label: "Type / status",
            render: (row: PersonRow) =>
              `${titleCase(row.type)} · ${titleCase(row.status)}`,
          },
          ...(canManage
            ? [
                {
                  label: "",
                  render: (row: PersonRow) => (
                    <button
                      className="text-blue-700 hover:underline"
                      onClick={() => setEditing(row)}
                    >
                      Edit
                    </button>
                  ),
                },
              ]
            : []),
        ]}
        rows={items}
        empty="No people found."
      />
    </>
  );
}

function Locations({ canManage }: { canManage: boolean }) {
  const [items, setItems] = useState<LocationRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentRow[]>([]);
  const [editing, setEditing] = useState<LocationRow>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      setItems((await listLocations(1, search)).items);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  useEffect(() => {
    void refresh();
  }, [search]);
  useEffect(() => {
    listDepartments()
      .then((result) => setDepartments(result.items))
      .catch(() => undefined);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: LocationInput = {
      name: String(data.get("name")),
      type: String(data.get("type")) as LocationInput["type"],
      parentId: String(data.get("parentId") || "") || null,
      departmentId: String(data.get("departmentId") || "") || null,
    };
    try {
      await saveLocation(input, editing?.id);
      setMessage(editing ? "Location updated." : "Location created.");
      setEditing(undefined);
      form.reset();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  const parentChoices = items.filter(
    (item) =>
      item.id !== editing?.id &&
      (editing?.type === "ROOM"
        ? item.type === "FLOOR"
        : item.type !== "STORE"),
  );
  return (
    <>
      <Feedback message={message} error={error} />
      {canManage && (
        <FormCard
          key={editing?.id ?? "new-location"}
          title={editing ? "Edit location" : "Add location"}
          onSubmit={submit}
          onCancel={editing ? () => setEditing(undefined) : undefined}
        >
          <Input
            name="name"
            label="Location name"
            required
            defaultValue={editing?.name ?? ""}
          />
          <Select
            name="type"
            label="Type"
            defaultValue={editing?.type ?? "FLOOR"}
            options={[
              { value: "FLOOR", label: "Floor" },
              { value: "ROOM", label: "Room" },
              { value: "STORE", label: "Store" },
            ]}
          />
          <Select
            name="parentId"
            label="Parent location"
            defaultValue={editing?.parentId ?? ""}
            options={[
              { value: "", label: "No parent" },
              ...parentChoices.map((location) => ({
                value: location.id,
                label: `${location.name} · ${titleCase(location.type)}`,
              })),
            ]}
          />
          <Select
            name="departmentId"
            label="Department"
            defaultValue={editing?.departmentId ?? ""}
            options={[
              { value: "", label: "No department" },
              ...departments.map((dept) => ({
                value: dept.id,
                label: dept.name,
              })),
            ]}
          />
        </FormCard>
      )}
      <DataList
        title="Locations"
        search={search}
        onSearch={setSearch}
        columns={[
          {
            label: "Location",
            render: (row: LocationRow) => (
              <>
                <strong>{row.name}</strong>
                <small className="block text-slate-500">
                  {row.parent?.name ? `Inside ${row.parent.name}` : "Top level"}
                </small>
              </>
            ),
          },
          { label: "Type", render: (row: LocationRow) => titleCase(row.type) },
          {
            label: "Department",
            render: (row: LocationRow) => row.department?.name ?? "—",
          },
          ...(canManage
            ? [
                {
                  label: "",
                  render: (row: LocationRow) => (
                    <button
                      className="text-blue-700 hover:underline"
                      onClick={() => setEditing(row)}
                    >
                      Edit
                    </button>
                  ),
                },
              ]
            : []),
        ]}
        rows={items}
        empty="No locations found."
      />
    </>
  );
}

function Categories({ roles }: { roles: RoleCode[] }) {
  const canCreate = roles.some((role) => ["SA", "IT", "ST"].includes(role));
  const [items, setItems] = useState<CategoryRow[]>([]);
  const [editing, setEditing] = useState<CategoryRow>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      setItems((await listCategories(1, search)).items);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  useEffect(() => {
    void refresh();
  }, [search]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    let fields: CategoryInput["customFields"];
    try {
      fields = JSON.parse(
        String(data.get("customFields") || "[]"),
      ) as CategoryInput["customFields"];
    } catch {
      setError("Custom fields must be valid JSON.");
      return;
    }
    const input: CategoryInput = {
      name: String(data.get("name")),
      code: String(data.get("code")),
      trackingType: String(
        data.get("trackingType"),
      ) as CategoryInput["trackingType"],
      returnable: data.get("returnable") === "on",
      hasStorage: data.get("hasStorage") === "on",
      ownerRoleCode: String(data.get("ownerRoleCode")) as "IT" | "ST",
      depreciationYears: String(data.get("depreciationYears") || "")
        ? Number(data.get("depreciationYears"))
        : null,
      customFields: fields,
    };
    try {
      await saveCategory(input, editing?.id);
      setMessage(editing ? "Category updated." : "Category created.");
      setEditing(undefined);
      form.reset();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  async function toggle(category: CategoryRow) {
    try {
      await setCategoryActive(category.id, !category.isActive);
      setMessage(
        `Category ${category.isActive ? "deactivated" : "activated"}.`,
      );
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  const editable = (category: CategoryRow) =>
    roles.includes("SA") || roles.includes(category.ownerRole.code);
  const blank: Partial<CategoryRow> = editing ?? {};
  return (
    <>
      <Feedback message={message} error={error} />
      {canCreate && (
        <FormCard
          key={editing?.id ?? "new-category"}
          title={editing ? "Edit category" : "Add category"}
          onSubmit={submit}
          onCancel={editing ? () => setEditing(undefined) : undefined}
        >
          <Input
            name="name"
            label="Category name"
            required
            defaultValue={blank.name ?? ""}
          />
          <Input
            name="code"
            label="Code"
            required
            defaultValue={blank.code ?? ""}
          />
          <Select
            name="trackingType"
            label="Tracking type"
            defaultValue={blank.trackingType ?? "ASSET"}
            options={[
              { value: "ASSET", label: "Individual assets" },
              { value: "QUANTITY", label: "Quantity" },
            ]}
          />
          <Select
            name="ownerRoleCode"
            label="Owner role"
            defaultValue={
              blank.ownerRole?.code ??
              (roles.includes("ST") && !roles.includes("IT") ? "ST" : "IT")
            }
            options={[
              ...(roles.includes("SA") || roles.includes("IT")
                ? [{ value: "IT", label: "IT Admin" }]
                : []),
              ...(roles.includes("SA") || roles.includes("ST")
                ? [{ value: "ST", label: "Store Officer" }]
                : []),
            ]}
          />
          <Input
            name="depreciationYears"
            label="Depreciation years"
            type="number"
            min={1}
            defaultValue={blank.depreciationYears ?? ""}
          />
          <Check
            name="returnable"
            label="Returnable"
            defaultChecked={blank.returnable ?? false}
          />
          <Check
            name="hasStorage"
            label="Contains storage"
            defaultChecked={blank.hasStorage ?? false}
          />
          <label className="text-sm font-medium sm:col-span-2">
            Custom fields (JSON array)
            <textarea
              name="customFields"
              rows={3}
              defaultValue={JSON.stringify(blank.customFields ?? [], null, 2)}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
              placeholder={
                '[{"key":"capacity","label":"Capacity","type":"NUMBER","required":true}]'
              }
            />
          </label>
        </FormCard>
      )}
      <DataList
        title="Categories"
        search={search}
        onSearch={setSearch}
        columns={[
          {
            label: "Category",
            render: (row: CategoryRow) => (
              <>
                <strong>{row.name}</strong>
                <small className="block text-slate-500">
                  {row.code} · {row._count?.items ?? 0} items
                </small>
              </>
            ),
          },
          {
            label: "Tracking",
            render: (row: CategoryRow) => titleCase(row.trackingType),
          },
          { label: "Owner", render: (row: CategoryRow) => row.ownerRole.name },
          {
            label: "Depreciation",
            render: (row: CategoryRow) =>
              row.depreciationYears ? `${row.depreciationYears} years` : "—",
          },
          {
            label: "Status",
            render: (row: CategoryRow) =>
              row.isActive ? "Active" : "Inactive",
          },
          ...(canCreate
            ? [
                {
                  label: "Actions",
                  render: (row: CategoryRow) => (
                    <div className="flex gap-3">
                      {editable(row) && (
                        <button
                          className="text-blue-700 hover:underline"
                          onClick={() => setEditing(row)}
                        >
                          Edit
                        </button>
                      )}
                      {editable(row) && (
                        <button
                          className="text-blue-700 hover:underline"
                          onClick={() => void toggle(row)}
                        >
                          {row.isActive ? "Deactivate" : "Activate"}
                        </button>
                      )}
                    </div>
                  ),
                },
              ]
            : []),
        ]}
        rows={items}
        empty="No categories found."
      />
    </>
  );
}

function Items({ roles }: { roles: RoleCode[] }) {
  const canCreate = roles.some((role) => ["SA", "IT", "ST"].includes(role));
  const [items, setItems] = useState<ItemRow[]>([]);
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [editing, setEditing] = useState<ItemRow>();
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refresh = async () => {
    try {
      setItems((await listItems(1, search)).items);
      setError("");
    } catch (cause) {
      setError(errorText(cause));
    }
  };
  useEffect(() => {
    void refresh();
  }, [search]);
  useEffect(() => {
    listCategories(1, "", true)
      .then((result) => setCategories(result.items))
      .catch(() => undefined);
  }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const input: ItemInput = {
      categoryId: String(data.get("categoryId")),
      name: String(data.get("name")),
      brand: String(data.get("brand") || "") || null,
      model: String(data.get("model") || "") || null,
      unit: String(data.get("unit")),
      reorderLevel: Number(data.get("reorderLevel")),
    };
    try {
      await saveItem(input, editing?.id);
      setMessage(editing ? "Item updated." : "Item created.");
      setEditing(undefined);
      form.reset();
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  async function toggle(item: ItemRow) {
    try {
      await setItemActive(item.id, !item.isActive);
      setMessage(`Item ${item.isActive ? "deactivated" : "activated"}.`);
      await refresh();
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  async function upload(item: ItemRow, file?: File) {
    if (!file) return;
    try {
      const photoUrl = await uploadItemPhoto(item.id, file);
      setItems((current) =>
        current.map((entry) =>
          entry.id === item.id
            ? { ...entry, photoUrl: photoUrl ?? null }
            : entry,
        ),
      );
      setMessage("Item photo uploaded securely.");
    } catch (cause) {
      setError(errorText(cause));
    }
  }
  const blank: Partial<ItemRow> = editing ?? {};
  const editable = (item: ItemRow) =>
    roles.includes("SA") || roles.includes(item.category.ownerRole.code);
  return (
    <>
      <Feedback message={message} error={error} />
      {canCreate && (
        <FormCard
          key={editing?.id ?? "new-item"}
          title={editing ? "Edit item" : "Add item"}
          onSubmit={submit}
          onCancel={editing ? () => setEditing(undefined) : undefined}
        >
          <Select
            name="categoryId"
            label="Category"
            required
            defaultValue={blank.categoryId ?? ""}
            options={[
              { value: "", label: "Select category" },
              ...categories
                .filter(
                  (category) =>
                    roles.includes("SA") ||
                    roles.includes(category.ownerRole.code),
                )
                .map((category) => ({
                  value: category.id,
                  label: `${category.name} · ${category.code}`,
                })),
            ]}
          />
          <Input
            name="name"
            label="Item name"
            required
            defaultValue={blank.name ?? ""}
          />
          <Input name="brand" label="Brand" defaultValue={blank.brand ?? ""} />
          <Input name="model" label="Model" defaultValue={blank.model ?? ""} />
          <Input
            name="unit"
            label="Unit"
            required
            defaultValue={blank.unit ?? "each"}
          />
          <Input
            name="reorderLevel"
            label="Reorder level"
            type="number"
            min={0}
            required
            defaultValue={blank.reorderLevel ?? 0}
          />
        </FormCard>
      )}
      <DataList
        title="Items"
        search={search}
        onSearch={setSearch}
        columns={[
          {
            label: "Item",
            render: (row: ItemRow) => (
              <div className="flex items-center gap-3">
                {row.photoUrl ? (
                  <img
                    src={row.photoUrl}
                    alt=""
                    className="size-10 rounded-md object-cover"
                  />
                ) : (
                  <span className="flex size-10 items-center justify-center rounded-md bg-slate-100 text-xs text-slate-500">
                    IMG
                  </span>
                )}
                <span>
                  <strong className="block">{row.name}</strong>
                  <small className="text-slate-500">
                    {row.brand || row.model
                      ? [row.brand, row.model].filter(Boolean).join(" · ")
                      : "No brand or model"}
                  </small>
                </span>
              </div>
            ),
          },
          { label: "Category", render: (row: ItemRow) => row.category.name },
          {
            label: "Unit / reorder",
            render: (row: ItemRow) => `${row.unit} · ${row.reorderLevel}`,
          },
          {
            label: "Status",
            render: (row: ItemRow) => (row.isActive ? "Active" : "Inactive"),
          },
          {
            label: "Actions",
            render: (row: ItemRow) =>
              editable(row) ? (
                <div className="flex gap-3">
                  {" "}
                  <button
                    className="text-blue-700 hover:underline"
                    onClick={() => setEditing(row)}
                  >
                    Edit
                  </button>
                  <button
                    className="text-blue-700 hover:underline"
                    onClick={() => void toggle(row)}
                  >
                    {row.isActive ? "Deactivate" : "Activate"}
                  </button>
                  <label className="cursor-pointer text-blue-700 hover:underline">
                    Photo
                    <input
                      className="sr-only"
                      type="file"
                      accept="image/jpeg,image/png"
                      onChange={(event) =>
                        void upload(row, event.target.files?.[0])
                      }
                    />
                  </label>
                </div>
              ) : (
                "—"
              ),
          },
        ]}
        rows={items}
        empty="No items found."
      />
    </>
  );
}

function FormCard({
  title,
  onSubmit,
  onCancel,
  children,
}: {
  title: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel?: () => void;
  children: ReactNode;
}) {
  return (
    <form
      onSubmit={onSubmit}
      className="mb-5 rounded-xl border border-slate-200 bg-white p-5"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        {onCancel && (
          <button
            className="text-sm text-slate-500 hover:underline"
            type="button"
            onClick={onCancel}
          >
            Cancel edit
          </button>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
      <button className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800">
        {title.startsWith("Edit") ? "Save changes" : "Add record"}
      </button>
    </form>
  );
}

function DataList<T extends { id: string }>({
  title,
  search,
  onSearch,
  columns,
  rows,
  empty,
}: {
  title: string;
  search: string;
  onSearch: (value: string) => void;
  columns: Array<{ label: string; render: (row: T) => ReactNode }>;
  rows: T[];
  empty: string;
}) {
  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4">
        <h2 className="font-semibold">{title}</h2>
        <input
          aria-label={`Search ${title}`}
          className="min-w-0 rounded-lg border border-slate-300 px-3 py-2 text-sm"
          placeholder="Search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500">
            <tr>
              {columns.map((column, index) => (
                <th key={`${column.label}-${index}`} className="px-4 py-3">
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((row) => (
              <tr key={row.id}>
                {columns.map((column, index) => (
                  <td key={`${row.id}-${index}`} className="px-4 py-3">
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length === 0 && (
          <p className="p-6 text-center text-sm text-slate-500">{empty}</p>
        )}
      </div>
    </section>
  );
}

function Input({
  name,
  label,
  type = "text",
  required = false,
  min,
  defaultValue = "",
}: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  min?: number;
  defaultValue?: string | number;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <input
        name={name}
        type={type}
        required={required}
        min={min}
        defaultValue={defaultValue}
        className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 font-normal"
      />
    </label>
  );
}

function Select({
  name,
  label,
  options,
  defaultValue = "",
  required = false,
}: {
  name: string;
  label: string;
  options: Array<{ value: string; label: string }>;
  defaultValue?: string;
  required?: boolean;
}) {
  return (
    <label className="text-sm font-medium">
      {label}
      <select
        name={name}
        required={required}
        defaultValue={defaultValue}
        className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-normal"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Check({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex items-center gap-2 self-end rounded-lg border border-slate-200 px-3 py-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={defaultChecked} />
      {label}
    </label>
  );
}

function Feedback({ message, error }: { message: string; error: string }) {
  if (error)
    return (
      <p
        className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        role="alert"
      >
        {error}
      </p>
    );
  if (message)
    return (
      <p
        className="mb-4 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800"
        role="status"
      >
        {message}
      </p>
    );
  return null;
}

function titleCase(value: string) {
  return value
    .toLowerCase()
    .replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}
function errorText(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : error instanceof Error
      ? error.message
      : "The request could not be completed.";
}
