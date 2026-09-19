import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Chapter, ChatMessage } from "../lib/types";

// Short polling, not a WebSocket - a deliberate cost/ops tradeoff (see
// docs/PLAN.md's Stack section). 5s keeps the chat feeling responsive
// without hammering the API; revisit this interval if usage at the
// largest (5,000-member) chapters proves it wrong.
const POLL_INTERVAL_MS = 5000;

export function ChapterChat() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [selfMuted, setSelfMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursor = useRef<string | undefined>(undefined);
  const logRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!chapterId) return;
    api.joinChapter(chapterId).catch(() => {
      /* already a member, or will surface on first action below */
    });
    api.getChapter(chapterId).then(setChapter).catch((err: unknown) => setError(String(err)));
  }, [chapterId]);

  useEffect(() => {
    if (!chapterId) return;
    let cancelled = false;

    async function poll() {
      try {
        const page = await api.listMessages(chapterId!, cursor.current);
        if (cancelled) return;
        if (page.messages.length > 0) {
          setMessages((prev) => [...prev, ...page.messages]);
          cursor.current = page.nextCursor;
        }
      } catch (err) {
        if (!cancelled) setError(String(err));
      }
    }

    poll();
    const timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [chapterId]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !draft.trim()) return;
    try {
      await api.postMessage(chapterId, draft);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send message");
    }
  }

  async function toggleSelfMute() {
    if (!chapterId) return;
    const next = !selfMuted;
    try {
      await api.setSelfMute(chapterId, next);
      setSelfMuted(next);
      setMessages([]);
      cursor.current = undefined;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update mute preference");
    }
  }

  return (
    <div className="page">
      <h2>{chapter ? `${chapter.name} — ${chapter.city}` : "Chapter"}</h2>
      {chapter?.mode === "announcement-only" && (
        <p className="muted-toggle">This chapter is announcement-only right now.</p>
      )}
      <label className="muted-toggle">
        <input type="checkbox" checked={selfMuted} onChange={toggleSelfMute} /> Only show
        Leader/Admin messages
      </label>

      <div className="chat-log" ref={logRef}>
        {messages.map((m) => (
          <div className="chat-message" key={m.id}>
            <div className="meta">
              {m.senderRole} &middot; {new Date(m.sentAt).toLocaleTimeString()}
            </div>
            <div>{m.text}</div>
          </div>
        ))}
        {messages.length === 0 && <p style={{ color: "var(--muted)" }}>No messages yet.</p>}
      </div>

      <form className="chat-form" onSubmit={handleSend}>
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Message (text and emoji only)"
          maxLength={2000}
        />
        <button className="btn" type="submit">
          Send
        </button>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
