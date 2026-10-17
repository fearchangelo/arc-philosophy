import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, INBOX_CHANGED_EVENT } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { initials } from "../lib/initials";
import { renderMarkdown } from "../lib/renderMarkdown";
import type { InboxMessage, InboxThread as Thread } from "../lib/types";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { locale, t, tn } from "../i18n";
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
// Facilitators (anyone in it can reply), or an announcement (read-only -
// a Member answers it by writing to the Facilitators instead).
export function InboxThread() {
  const { threadId } = useParams<{ threadId: string }>();
  const [thread, setThread] = useState<Thread | null>(null);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [canReply, setCanReply] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const token = getIdToken();
  const me = token ? decodeClaims(token).sub : undefined;

  async function load() {
    if (!threadId) return;
    const r = await api.getInboxThread(threadId);
    setThread(r.thread);
    setMessages(r.messages);
    setCanReply(r.canReply);
    // Opening it marks it read (server side) - the badge follows.
    window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
  }

  usePageLoading(!thread && !error);
  useEffect(() => {
    load().catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [threadId]);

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

  if (!thread) {
    return <div className="page">{error && <p className="error">{error}</p>}</div>;
  }

  return (
    <div className="page">
      <Link className="link-btn" style={{ display: "inline-block", marginBottom: 12 }} to="/inbox">
        {t("inbox.back")}
      </Link>
      <h2 style={{ marginBottom: 4 }}>{thread.subject}</h2>
      <p className="hint" style={{ marginTop: 0 }}>
        {thread.kind === "announcement"
          ? thread.createdBy === me
            ? tn("inbox.sentTo", thread.recipientCount ?? 0, { group: thread.chapterName })
            : t("inbox.announcementFrom", { group: thread.chapterName })
          : thread.memberId === me
            ? t("inbox.withFacilitators", { group: thread.chapterName })
            : t("inbox.withMember", { name: thread.memberName ?? "", group: thread.chapterName })}
      </p>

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
              <span className="distance">{formatWhen(m.sentAt)}</span>
            </div>
            <div
              className="chapter-description"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(m.body) }}
            />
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
    </div>
  );
}
