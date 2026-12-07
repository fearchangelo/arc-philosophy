import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin } from "../lib/auth";
import type { InboxEntry } from "../lib/types";
import { locale, t, tn } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

function formatWhen(at: string): string {
  return new Date(at).toLocaleString(locale(), {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// Direct messages (api/src/inbox/) - a Member's conversations with their
// groups' Facilitators, and the announcements Facilitators send. Opened
// from TopNav's envelope icon, left of the bell.
export function Inbox() {
  const [entries, setEntries] = useState<InboxEntry[] | null>(null);
  const [ledIds, setLedIds] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = getIdToken();
  const admin = token ? isAdmin(decodeClaims(token)) : false;

  usePageLoading((!entries || !ledIds) && !error);
  useEffect(() => {
    api
      .listInbox()
      .then((r) => setEntries(r.entries))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .getMyLeaderships()
      .then(setLedIds)
      .catch(() => setLedIds([]));
  }, []);

  const canAnnounce = admin || (ledIds?.length ?? 0) > 0;

  return (
    <div className="page">
      <h2>{t("nav.inbox")}</h2>
      <div className="inbox-actions">
        <Link className="btn" to="/inbox/new">
          {t("inbox.messageFacilitators")}
        </Link>
        {canAnnounce && (
          <Link className="btn outline" to="/inbox/contact">
            {t("inbox.contactMembers")}
          </Link>
        )}
      </div>

      {error && <p className="error">{error}</p>}
      {entries && entries.length === 0 && <p className="muted">{t("inbox.empty")}</p>}

      {entries && entries.length > 0 && (
        <ul className="chapter-list inbox-list">
          {entries.map((e) => (
            <li key={e.threadId} className={e.unread ? "unread" : undefined}>
              <Link to={`/inbox/${encodeURIComponent(e.threadId)}`} className="inbox-row">
                {/* One conversation per person: titled by who it's with
                    (the member, or - for the member - the group), not by
                    a subject. Announcements keep their subject. */}
                <span className="inbox-row-top">
                  <strong>{e.kind === "member" ? e.withName : e.subject}</strong>
                  <span className="distance">{formatWhen(e.lastAt)}</span>
                </span>
                <span className="inbox-row-meta">
                  {e.sent
                    ? tn("inbox.sentTo", e.recipientCount ?? 0, { group: e.chapterName })
                    : e.kind === "announcement"
                      ? t("inbox.announcementFrom", { group: e.chapterName })
                      : e.withName === e.chapterName
                        ? t("inbox.facilitators")
                        : e.chapterName}
                </span>
                <span className="hint inbox-row-snippet">
                  {e.lastSenderName}: {e.lastDeleted ? t("inbox.messageDeleted") : e.lastSnippet}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
