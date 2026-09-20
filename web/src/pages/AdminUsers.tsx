import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { ConfirmDialog } from "../components/ConfirmDialog";
import type { AdminUserSummary } from "../lib/types";

// Admin-only (see NewChapter.tsx's comment) - the API itself also enforces
// this via requireAdmin. Every account in the pool, Google federation and
// phone/OTP alike (api/src/admin/users-repo.ts's listAllUsers), with the
// only "manage" action this screen offers: grant/revoke the single global
// Admin tier (SPEC.md's Users & Access Control) - per-chapter Leader
// promotion already lives on the chapter roster (ChapterMembersPanel.tsx),
// since that's a chapter-scoped action, not an account-wide one.
export function AdminUsers() {
  const token = getIdToken();
  const myUserId = token ? decodeClaims(token).sub : "";

  const [users, setUsers] = useState<AdminUserSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [busySub, setBusySub] = useState<string | null>(null);
  const [confirmRevoke, setConfirmRevoke] = useState<AdminUserSummary | null>(null);

  function load() {
    api
      .listAllUsers()
      .then(setUsers)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }

  useEffect(load, []);

  async function handleGrant(sub: string) {
    setBusySub(sub);
    setError(null);
    try {
      await api.grantAdmin(sub);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not grant Admin");
    } finally {
      setBusySub(null);
    }
  }

  async function handleConfirmRevoke() {
    if (!confirmRevoke) return;
    setBusySub(confirmRevoke.sub);
    setError(null);
    try {
      await api.revokeAdmin(confirmRevoke.sub);
      setConfirmRevoke(null);
      load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove Admin");
    } finally {
      setBusySub(null);
    }
  }

  const visible = users?.filter((u) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return u.displayName.toLowerCase().includes(q) || u.email.toLowerCase().includes(q);
  });

  return (
    <div className="page">
      <div className="page-header">
        <h2>Users</h2>
      </div>

      <div className="filter-bar">
        <input placeholder="Filter by name or email" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>

      {error && <p className="error">{error}</p>}
      {!visible && !error && <p className="loading">Loading&hellip;</p>}
      {visible && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Joined</th>
                <th>Admin</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((u) => (
                <tr key={u.sub}>
                  <td>{u.displayName}</td>
                  <td>{u.email || "—"}</td>
                  <td>{u.createdAt ? new Date(u.createdAt).toLocaleDateString() : "—"}</td>
                  <td>{u.isAdmin ? "Admin" : "—"}</td>
                  <td>
                    {u.isAdmin ? (
                      <button
                        className="mute-btn"
                        onClick={() => setConfirmRevoke(u)}
                        disabled={busySub === u.sub || u.sub === myUserId}
                        title={u.sub === myUserId ? "You can't remove your own Admin access" : undefined}
                      >
                        Remove Admin
                      </button>
                    ) : (
                      <button className="mute-btn" onClick={() => handleGrant(u.sub)} disabled={busySub === u.sub}>
                        {busySub === u.sub ? "Saving…" : "Make Admin"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={5}>No users match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={confirmRevoke !== null}
        message={`Remove Admin access from ${confirmRevoke?.displayName}?`}
        confirmLabel={busySub === confirmRevoke?.sub ? "Removing…" : "Remove Admin"}
        danger
        busy={busySub === confirmRevoke?.sub}
        onConfirm={handleConfirmRevoke}
        onCancel={() => setConfirmRevoke(null)}
      />
    </div>
  );
}
