import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, NOTIFICATIONS_CHANGED_EVENT } from "../lib/api";
import type { Chapter, Notification } from "../lib/types";
import { initials } from "../lib/initials";
import { locale, t } from "../i18n";
import { formatMeetingDate } from "../lib/formatMeeting";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { usePageLoading } from "../lib/pageReady";
import { LineIcon } from "../components/LineIcon";

// "3 hours ago", "2 days ago" - in the app's language.
function formatAgo(createdAt: string, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(locale(), { numeric: "auto" });
  const minutes = Math.max(0, Math.round((now - new Date(createdAt).getTime()) / 60000));
  if (minutes < 60) return rtf.format(-minutes, "minute");
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return rtf.format(-hours, "hour");
  return rtf.format(-Math.floor(hours / 24), "day");
}

// The group a notification is about, shown with its logo: meeting
// reminders link to /chapters/{chapterId}/meetings/{date}, a Facilitator
// promotion to /chapters/{chapterId} (an Admin one has no link). A
// Facilitator taking someone off a meeting links to it, or to the group's
// /meetings when it was all their upcoming ones.
function groupChapterId(n: Notification): string | null {
  if (!GROUP_TYPES.includes(n.type) || !n.link) return null;
  return /^\/chapters\/([^/]+)/.exec(n.link)?.[1] ?? null;
}

const GROUP_TYPES: Notification["type"][] = [
  "meeting_reminder",
  "meeting_today",
  "role_elevated",
  "rsvp_removed",
  "rsvp_waitlisted",
];

// The meeting a notification's link points at, for the wording below -
// null for a link to the group or its meetings list.
function meetingDate(n: Notification): string | null {
  return /\/meetings\/(\d{4}-\d{2}-\d{2})$/.exec(n.link ?? "")?.[1] ?? null;
}

// What a Facilitator did with this member's RSVP, and what they can do
// about it - the translated version of the push text
// (api/src/meetings/attendance.ts).
function rsvpChangeCopy(n: Notification, name: string): { what: string; why: string } {
  const date = meetingDate(n);
  if (n.type === "rsvp_waitlisted") {
    return {
      what: t("notifications.rsvpWaitlisted", { name, date: date ? formatMeetingDate(date) : "" }),
      why: t("notifications.rsvpWaitlistedWhy"),
    };
  }
  return {
    what: date
      ? t("notifications.rsvpRemoved", { name, date: formatMeetingDate(date) })
      : t("notifications.rsvpRemovedUpcoming", { name }),
    why: t("notifications.rsvpRemovedWhy"),
  };
}

function NotificationText({ n, chapter }: { n: Notification; chapter?: Chapter }) {
  const when = <span className="notification-when">{formatAgo(n.createdAt)}</span>;
  // Group notifications are rendered here rather than from their stored
  // title/body (those are the English push text), with the group's logo.
  if (GROUP_TYPES.includes(n.type) && chapter) {
    const today = n.type === "meeting_today";
    return (
      <>
        {chapter.logoUrl || chapter.groupPhotoUrl ? (
          <img
            className="notification-logo"
            src={chapter.logoUrl ?? chapter.groupPhotoUrl!}
            alt=""
          />
        ) : (
          <span className="notification-logo notification-logo-placeholder" aria-hidden="true">
            {initials(chapter.name)}
          </span>
        )}
        <span className="notification-copy">
          {n.type === "role_elevated" ? (
            <span>
              <strong>{t("notifications.promotedFacilitator", { name: chapter.name })}</strong>
            </span>
          ) : n.type === "rsvp_removed" || n.type === "rsvp_waitlisted" ? (
            <span>
              <strong>{rsvpChangeCopy(n, chapter.name).what}</strong>{" "}
              {rsvpChangeCopy(n, chapter.name).why}
            </span>
          ) : (
            <span>
              <strong>
                {t(today ? "notifications.meetingToday" : "notifications.meetingThisWeek", {
                  name: chapter.name,
                })}
              </strong>{" "}
              {t(
                today ? "notifications.confirmAttendanceToday" : "notifications.confirmAttendance",
              )}
            </span>
          )}
          {when}
        </span>
      </>
    );
  }
  return (
    <span className="notification-copy">
      <strong>{n.title}</strong>
      {n.body && <span>{n.body}</span>}
      {when}
    </span>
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
  const [chapters, setChapters] = useState<Record<string, Chapter>>({});

  usePageLoading(!items && !error);
  useEffect(() => {
    api
      .listNotifications()
      .then(async (list) => {
        setItems(list);
        // Each reminded group's name and logo - usually just one or two.
        const ids = [...new Set(list.map(groupChapterId).filter((id) => id !== null))];
        void Promise.allSettled(ids.map((id) => api.getChapter(id))).then((results) => {
          const byId: Record<string, Chapter> = {};
          for (const r of results) if (r.status === "fulfilled") byId[r.value.id] = r.value;
          setChapters(byId);
        });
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
                  <NotificationText n={n} chapter={chapters[groupChapterId(n) ?? ""]} />
                </Link>
              ) : (
                <div className="notification-text">
                  <NotificationText n={n} chapter={chapters[groupChapterId(n) ?? ""]} />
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
