import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Chapter, Membership } from "../lib/types";

// Leader/Admin-only roster (same tier as the RSVP list - see
// api/src/http/handler.ts's GET /chapters/{chapterId}/members). Name
// filtering is client-side, same pattern as AdminAuditLog.tsx - even the
// largest chapter's membership (docs/PLAN.md: up to ~5,000) is a small
// enough payload to filter in the browser rather than round-trip per
// keystroke.
export function ChapterMembers() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapterId) return;
    api.getChapter(chapterId).then(setChapter).catch(() => {});
    api
      .listMembers(chapterId)
      .then(setMembers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [chapterId]);

  const visible = useMemo(() => {
    if (!members) return members;
    const sorted = [...members].sort((a, b) => (a.userName ?? "Member").localeCompare(b.userName ?? "Member"));
    if (!filter.trim()) return sorted;
    const q = filter.trim().toLowerCase();
    return sorted.filter((m) => (m.userName ?? "Member").toLowerCase().includes(q));
  }, [members, filter]);

  return (
    <div className="page">
      <h2>{chapter ? `${chapter.name} — Members` : "Members"}</h2>

      <input
        placeholder="Filter by name"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={{
          width: "100%",
          padding: "11px 14px",
          border: "1px solid var(--line-strong)",
          borderRadius: "var(--radius-sm)",
          background: "var(--surface)",
          marginBottom: 20,
        }}
      />

      {error && <p className="error">{error}</p>}
      {!visible && !error && <p>Loading&hellip;</p>}
      {visible && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Meetings Attended</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((m) => (
                <tr key={m.userId}>
                  <td>{m.userName ?? "Member"}</td>
                  <td style={{ textTransform: "capitalize" }}>{m.role}</td>
                  <td>{m.meetingsAttended ?? 0}</td>
                  <td>{new Date(m.joinedAt).toLocaleDateString()}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={4}>{filter ? "No members match." : "No members yet."}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
