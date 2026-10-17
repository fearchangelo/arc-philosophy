import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, INBOX_CHANGED_EVENT } from "../lib/api";
import type { ChapterSummary } from "../lib/types";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// A Member's feedback or question to one of their groups' Facilitators
// (POST /chapters/{id}/facilitator-messages) - continues their existing
// conversation with that group if there is one. ?chapterId= preselects
// the group (the group page's "Message Facilitators" tile).
export function NewInboxMessage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<ChapterSummary[] | null>(null);
  const [chapterId, setChapterId] = useState(params.get("chapterId") ?? "");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePageLoading(!groups && !error);
  useEffect(() => {
    Promise.all([api.getMyMemberships(), api.listChapters()])
      .then(([ids, all]) => {
        const mine = all.filter((c) => ids.includes(c.id));
        setGroups(mine);
        setChapterId((current) => current || (mine.length === 1 ? mine[0].id : ""));
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, []);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId) return;
    setSending(true);
    setError(null);
    try {
      const { threadId } = await api.messageFacilitators(chapterId, { subject, body });
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
      navigate(`/inbox/${encodeURIComponent(threadId)}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("inbox.couldNotSend"));
      setSending(false);
    }
  }

  return (
    <div className="page">
      <Link className="link-btn" style={{ display: "inline-block", marginBottom: 12 }} to="/inbox">
        {t("inbox.back")}
      </Link>
      <h2>{t("inbox.messageFacilitators")}</h2>
      <p className="hint" style={{ marginTop: -8 }}>
        {t("inbox.messageFacilitatorsHint")}
      </p>

      {groups && groups.length === 0 ? (
        <p className="muted">{t("inbox.joinGroupFirst")}</p>
      ) : (
        <form className="form-grid" onSubmit={handleSend}>
          <label>
            {t("inbox.group")}
            <select value={chapterId} onChange={(e) => setChapterId(e.target.value)} required>
              <option value="" disabled>
                {t("inbox.pickGroup")}
              </option>
              {groups?.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("inbox.subject")}
            <input
              value={subject}
              maxLength={150}
              onChange={(e) => setSubject(e.target.value)}
              placeholder={t("inbox.subjectPlaceholder")}
            />
          </label>
          <div className="form-field">
            {t("inbox.message")}
            <MarkdownEditor value={body} onChange={setBody} required />
          </div>
          {error && <p className="error">{error}</p>}
          <button className="btn" type="submit" disabled={sending || !chapterId || !body.trim()}>
            {sending ? t("inbox.sending") : t("inbox.send")}
          </button>
        </form>
      )}
    </div>
  );
}
