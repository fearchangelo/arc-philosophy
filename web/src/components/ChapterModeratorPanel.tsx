import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

// Admin-only controls that don't fit inline in the chat view - appointing a
// Leader by email (see api/src/admin/users-repo.ts for why email rather
// than raw Cognito sub) and a link to the chapter-edit form.
export function ChapterModeratorPanel({ chapterId }: { chapterId: string }) {
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleAppoint(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setStatus(null);
    try {
      const user = await api.findUserByEmail(email.trim());
      await api.appointLeader(chapterId, user.sub);
      setStatus(`${user.email} is now a Leader of this chapter.`);
      setEmail("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not appoint Leader");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="admin-panel">
      <h3>Admin</h3>
      <form className="inline-form" onSubmit={handleAppoint}>
        <input
          type="email"
          placeholder="member@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <button className="btn outline" type="submit" disabled={submitting}>
          Appoint Leader
        </button>
      </form>
      {status && <p style={{ fontSize: 13 }}>{status}</p>}
      {error && <p className="error">{error}</p>}
      <Link to={`/chapters/${chapterId}/edit`}>Edit chapter details</Link>
    </div>
  );
}
