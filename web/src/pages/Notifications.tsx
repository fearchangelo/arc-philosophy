import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, NOTIFICATIONS_CHANGED_EVENT } from "../lib/api";
import type { Notification } from "../lib/types";
import { locale, t } from "../i18n";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { usePageLoading } from "../lib/pageReady";
import { LineIcon } from "../components/LineIcon";

function formatWhen(createdAt: string): string {
  return new Date(createdAt).toLocaleString(locale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function NotificationText({ n }: { n: Notification }) {
  return (
    <>
      <span className="notification-head">
        <strong>{n.title}</strong>
        <span className="distance">{formatWhen(n.createdAt)}</span>
      </span>
      {n.body && <span className="notification-body">{n.body}</span>}
    </>
  );
}

// A per-user inbox (api/src/notifications/repo.ts) - not feature-flagged,
// unlike the backlog items elsewhere in this app, since this is base
// functionality rather than an experimental opt-in. Fetched once on
// mount, like most of this app's lists, not polled like chat - the two
// producers (a role change, a daily reminder job) are both low-frequency
// enough that near-real-time delivery isn't the point.
export function Notifications() {
  const [items, setItems] = useState<Notification[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null);

  usePageLoading(!items && !error);
  useEffect(() => {
    api
      .listNotifications()
      .then(async (list) => {
        setItems(list);
        // Opening this page marks everything read. The list keeps this
        // visit's unread highlight, so it still shows what was new.
        const unread = list.filter((n) => !n.read);
        if (unread.length === 0) return;
        await Promise.allSettled(unread.map((n) => api.markNotificationRead(n.id)));
        window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  async function handleDelete(id: string) {
    setConfirmingDeleteId(null);
    setBusyId(id);
    try {
      await api.deleteNotification(id);
      setItems((prev) => prev?.filter((n) => n.id !== id) ?? null);
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT));
    } catch (err) {
      setError(err instanceof Error ? err.message : t("notifications.couldNotDelete"));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="page">
      <h2>{t("nav.notifications")}</h2>
      {error && <p className="error">{error}</p>}
      {!items && !error && <p className="loading">{t("common.loading")}</p>}
      {items && items.length === 0 && <p className="muted">{t("notifications.empty")}</p>}

      {items && items.length > 0 && (
        <ul className="chapter-list">
          {items.map((n) => (
            <li
              key={n.id}
              className={n.link ? "notification-row link-row" : "notification-row"}
              style={{ background: n.read ? undefined : "var(--accent-soft)" }}
            >
              {/* With a link, the whole card opens it (link-row's ::before
                  overlay); the trash button sits above that overlay. */}
              {n.link ? (
                <Link to={n.link} className="notification-text">
                  <NotificationText n={n} />
                </Link>
              ) : (
                <div className="notification-text">
                  <NotificationText n={n} />
                </div>
              )}
              <button
                type="button"
                className="icon-btn notification-delete"
                aria-label={t("common.delete")}
                disabled={busyId === n.id}
                onClick={() => setConfirmingDeleteId(n.id)}
              >
                <LineIcon name="trash" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={confirmingDeleteId !== null}
        message={t("notifications.confirmDelete")}
        confirmLabel={t("common.delete")}
        danger
        onConfirm={() => confirmingDeleteId && handleDelete(confirmingDeleteId)}
        onCancel={() => setConfirmingDeleteId(null)}
      />
    </div>
  );
}
