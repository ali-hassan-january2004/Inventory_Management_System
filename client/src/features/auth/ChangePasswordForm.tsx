import { useState, type FormEvent } from "react";

type ChangePasswordFormProps = {
  forced: boolean;
  onSubmit: (currentPassword: string, newPassword: string) => Promise<void>;
};

export function ChangePasswordForm({
  forced,
  onSubmit,
}: ChangePasswordFormProps) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string>();
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(undefined);
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }
    if (newPassword.length < 10) {
      setError("Use at least 10 characters for your new password.");
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(currentPassword, newPassword);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Password could not be changed.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-12 text-slate-900">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="mb-6 flex size-11 items-center justify-center rounded-xl bg-blue-700 text-sm font-bold text-white">
          IMS
        </div>
        <h1 className="text-2xl font-semibold">
          {forced ? "Set your password" : "Change password"}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {forced
            ? "Your administrator provided a temporary password. Choose a new password to continue."
            : "Use at least 10 characters. Your password is stored securely."}
        </p>
        <form className="mt-7 space-y-4" onSubmit={handleSubmit}>
          <Field
            autoComplete="current-password"
            id="current-password"
            label={forced ? "Temporary password" : "Current password"}
            onChange={setCurrentPassword}
            value={currentPassword}
          />
          <Field
            autoComplete="new-password"
            id="new-password"
            label="New password"
            onChange={setNewPassword}
            value={newPassword}
          />
          <Field
            autoComplete="new-password"
            id="confirm-password"
            label="Confirm new password"
            onChange={setConfirmPassword}
            value={confirmPassword}
          />
          {error && (
            <p
              className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800"
              role="alert"
            >
              {error}
            </p>
          )}
          <button
            className="w-full rounded-lg bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 focus:outline-none focus:ring-2 focus:ring-blue-700 focus:ring-offset-2 disabled:opacity-60"
            disabled={submitting}
            type="submit"
          >
            {submitting ? "Saving…" : "Save new password"}
          </button>
        </form>
      </section>
    </main>
  );
}

type FieldProps = {
  id: string;
  label: string;
  autoComplete: string;
  value: string;
  onChange: (value: string) => void;
};

function Field({ id, label, autoComplete, value, onChange }: FieldProps) {
  return (
    <div>
      <label className="mb-1.5 block text-sm font-medium" htmlFor={id}>
        {label}
      </label>
      <input
        autoComplete={autoComplete}
        className="w-full rounded-lg border border-slate-300 px-3 py-2.5 outline-none transition focus:border-blue-700 focus:ring-2 focus:ring-blue-700/20"
        id={id}
        minLength={
          id === "new-password" || id === "confirm-password" ? 10 : undefined
        }
        onChange={(event) => onChange(event.target.value)}
        required
        type="password"
        value={value}
      />
    </div>
  );
}
