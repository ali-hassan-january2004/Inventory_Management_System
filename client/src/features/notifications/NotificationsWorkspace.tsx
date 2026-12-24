import { useEffect, useState } from "react";
import {
  ApiError,
  listNotifications,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  type NotificationRow,
} from "../../lib/api";

export function NotificationsWorkspace({
  onUnreadChange,
}: {
  onUnreadChange?: (count: number) => void;
}) {
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState("");

  const refresh = async () => {
    try {
      const res = await listNotifications(unreadOnly);
      setItems(res.items);
      setUnreadCount(res.unreadCount);
      onUnreadChange?.(res.unreadCount);
    } catch (cause) {
      setError(
        cause instanceof ApiError
          ? cause.message
          : "Could not load notifications.",
      );
    }
  };

  useEffect(() => {
    void refresh();
  }, [unreadOnly]);

  async function markRead(id: string) {
    try {
      await markNotificationReadApi(id);
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not update item.",
      );
    }
  }

  async function markAll() {
    try {
      await markAllNotificationsReadApi();
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof ApiError ? cause.message : "Could not mark all read.",
      );
    }
  }

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Notifications</h1>
          <p className="mt-1 text-sm text-slate-600">
            In-app updates for approvals, assignments, onboarding, exits, and
            alerts ({unreadCount} unread).
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={unreadOnly}
              onChange={(event) => setUnreadOnly(event.target.checked)}
            />
            Unread only
          </label>
          <button
            type="button"
            disabled={unreadCount === 0}
            onClick={() => void markAll()}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50 disabled:opacity-50"
          >
            Mark all read
          </button>
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      )}

      <section className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {items.length === 0 ? (
          <p className="p-6 text-sm text-slate-500">No notifications.</p>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className={`flex flex-wrap items-start justify-between gap-3 p-4 ${
                item.readAt ? "bg-white" : "bg-blue-50/40"
              }`}
            >
              <div>
                <p className="text-sm font-semibold">
                  {!item.readAt && (
                    <span className="mr-2 inline-block size-2 rounded-full bg-blue-600" />
                  )}
                  {item.title}
                </p>
                <p className="mt-1 text-sm text-slate-600">{item.message}</p>
                <p className="mt-1 text-xs text-slate-400">
                  {item.type} · {new Date(item.createdAt).toLocaleString()}
                </p>
              </div>
              {!item.readAt && (
                <button
                  type="button"
                  onClick={() => void markRead(item.id)}
                  className="text-xs font-semibold text-blue-700 hover:underline"
                >
                  Mark read
                </button>
              )}
            </div>
          ))
        )}
      </section>
    </div>
  );
}
