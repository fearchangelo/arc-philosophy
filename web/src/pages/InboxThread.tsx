import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, INBOX_CHANGED_EVENT } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { initials } from "../lib/initials";
import { Markdown } from "../components/Markdown";
import type { InboxMessage, InboxThread as Thread } from "../lib/types";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { locale, t, tn } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

function formatWhen(at: string): string {
  return new Date(at).toLocaleString(locale(), {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// One conversation from the Inbox: a Member's thread with their group's
// Facilitators (anyone in it can reply) - one per person, so announcements
// sent to them land here too - or the sender's record of an announcement
// (who it went to, each linking to their conversation). Older
// announcements are still their own read-only threads. Senders can edit
// and delete their own messages.
export function InboxThread() {
  const { threadId } = useParams<{ threadId: string }>();
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [canReply, setCanReply] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The message being edited in place (its id and the draft text).
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [deleting, setDeleting] = useState<InboxMessage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const token = getIdToken();
  const me = token ? decodeClaims(token).sub : undefined;

  const load = useCallback(async () => {
    if (!threadId) return;
    const r = await api.getInboxThread(threadId);
    setThread(r.thread);
    setMessages(r.messages);
    setCanReply(r.canReply);
    // Opening it marks it read (server side) - the badge follows.
    window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
  }, [threadId]);

  usePageLoading(!thread && !error);
  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [load]);

  async function handleReply(e: React.FormEvent) {
    e.preventDefault();
    if (!threadId || !reply.trim()) return;
    setSending(true);
    setError(null);
    try {
      await api.replyInInbox(threadId, reply);
      setReply("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("inbox.couldNotSend"));
    } finally {
      setSending(false);
    }
  }

  async function saveEdit() {
    if (!threadId || !editing || !editing.text.trim()) return;
    setEditBusy(true);
    setError(null);
    try {
      await api.editInboxMessage(threadId, editing.id, editing.text);
      setEditing(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("inbox.couldNotSend"));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDelete() {
    if (!threadId || !deleting) return;
    setDeleteBusy(true);
    setError(null);
    try {
      await api.deleteInboxMessage(threadId, deleting.id);
      setDeleting(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setDeleting(null);
    } finally {
      setDeleteBusy(false);
    }
  }

  if (!thread) {
    return <div className="page">{error && <p className="error">{error}</p>}</div>;
  }

  return (
    <div className="page">
      <BackLink to="/inbox" />
      {/* One conversation per person: titled by who it's with - the
          member (for Facilitators) or the group (for the member). An
          announcement keeps its subject. */}
      <h2 style={{ marginBottom: 4 }}>
        {thread.kind === "announcement"
          ? thread.subject
          : thread.memberId === me
            ? thread.chapterName
            : (thread.memberName ?? t("inbox.memberFallback"))}
      </h2>
      <p className="hint" style={{ marginTop: 0 }}>
        {thread.kind === "announcement"
          ? thread.createdBy === me
            ? tn("inbox.sentTo", thread.recipientCount ?? 0, { group: thread.chapterName })
            : t("inbox.announcementFrom", { group: thread.chapterName })
          : thread.memberId === me
            ? t("inbox.withFacilitators", { group: thread.chapterName })
            : thread.chapterName}
      </p>

      {thread.kind === "announcement" &&
        thread.createdBy === me &&
        thread.recipients &&
        thread.recipients.length > 0 && (
          <p className="inbox-recipients">
            {thread.recipients.map((r, i) => (
              <span key={r.userId}>
                {i > 0 && ", "}
                <Link to={`/inbox/${encodeURIComponent(`m-${thread.chapterId}-${r.userId}`)}`}>
                  {r.name}
                </Link>
              </span>
            ))}
          </p>
        )}

      <div className="inbox-messages">
        {messages.map((m) => (
          <div key={m.id} className={m.senderId === me ? "inbox-message mine" : "inbox-message"}>
            <div className="inbox-message-head">
              {m.senderProfilePictureUrl ? (
                <img className="inbox-avatar" src={m.senderProfilePictureUrl} alt="" />
              ) : (
                <span className="inbox-avatar" aria-hidden="true">
                  {initials(m.senderName)}
                </span>
              )}
              <strong>{m.senderName}</strong>
              {m.senderRole !== "member" && (
                <span className="pill">
                  {m.senderRole === "admin" ? t("inbox.roleAdmin") : t("inbox.roleFacilitator")}
                </span>
              )}
              <span className="distance">
                {formatWhen(m.sentAt)}
                {m.editedAt && !m.deleted && ` · ${t("chat.edited")}`}
              </span>
            </div>
            {m.deleted ? (
              <p className="muted inbox-deleted">{t("inbox.messageDeleted")}</p>
            ) : editing?.id === m.id ? (
              <form
                className="form-grid inbox-reply"
                onSubmit={(e) => {
                  e.preventDefault();
                  saveEdit();
                }}
              >
                <MarkdownEditor
                  value={editing.text}
                  onChange={(text) => setEditing({ id: m.id, text })}
                  rows={4}
                  required
                />
                <div className="inbox-edit-actions">
                  <button className="btn" type="submit" disabled={editBusy || !editing.text.trim()}>
                    {editBusy ? t("common.saving") : t("common.save")}
                  </button>
                  <button className="btn outline" type="button" onClick={() => setEditing(null)}>
                    {t("common.cancel")}
                  </button>
                </div>
              </form>
            ) : (
              <>
                {m.subject && thread.kind === "member" && (
                  <strong className="inbox-message-subject">{m.subject}</strong>
                )}
                <Markdown className="chapter-description" source={m.body} />
              </>
            )}
            {m.senderId === me && !m.deleted && editing?.id !== m.id && (
              <div className="inbox-message-actions">
                <button className="text-btn" onClick={() => setEditing({ id: m.id, text: m.body })}>
                  {t("common.edit")}
                </button>
                <button className="text-btn" onClick={() => setDeleting(m)}>
                  {t("common.delete")}
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

      {canReply && (
        <form className="form-grid inbox-reply" onSubmit={handleReply}>
          <MarkdownEditor
            value={reply}
            onChange={setReply}
            rows={4}
            placeholder={t("inbox.replyPlaceholder")}
            required
          />
          <button className="btn" type="submit" disabled={sending || !reply.trim()}>
            {sending ? t("inbox.sending") : t("inbox.send")}
          </button>
        </form>
      )}

      {thread.kind === "announcement" && thread.createdBy !== me && (
        <p className="hint">
          <Link to={`/inbox/new?chapterId=${thread.chapterId}`}>
            {t("inbox.replyToFacilitators")}
          </Link>
        </p>
      )}

      {error && <p className="error">{error}</p>}

      <ConfirmDialog
        open={deleting !== null}
        message={
          thread.kind === "announcement"
            ? t("inbox.deleteAnnouncementConfirm")
            : t("chat.deleteOwnConfirm")
        }
        confirmLabel={deleteBusy ? t("common.deleting") : t("common.delete")}
        danger
        busy={deleteBusy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
