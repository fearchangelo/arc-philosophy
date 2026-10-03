import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim, setPostLoginChapter } from "../lib/auth";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { GoogleMapsLink } from "../components/GoogleMapsLink";
import { MeetingReportForm } from "../components/MeetingReportForm";
import { MeetingReviewSection } from "../components/MeetingReviewSection";
import { isFirstEverRsvp } from "../lib/firstRsvp";
import { formatTime12h } from "../lib/formatMeeting";
import { shareLink } from "../lib/share";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { Chapter, Membership, MeetingWithReviews, TopicCatalogEntry } from "../lib/types";

function formatFullDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

// A single meeting's own page - date/time/location/topic in full (the
// detail MeetingsPanel.tsx's card used to hide behind a "Show topic &
// details" toggle, now removed there in favor of linking here), a
// Join/Leave RSVP action while the meeting is upcoming, and the
// rate-and-review flow once it's past. Reachable from any meeting link
// (Home.tsx's upcoming-meetings list, etc.) - `date` is the YYYY-MM-DD
// route param, matching how meetings/repo.ts keys them.
export function MeetingDetail() {
  const { chapterId, date } = useParams<{ chapterId: string; date: string }>();
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [meeting, setMeeting] = useState<MeetingWithReviews | null>(null);
  const [shareStatus, setShareStatus] = useState<"idle" | "copied">("idle");
  const [topicsByName, setTopicsByName] = useState<Map<string, TopicCatalogEntry>>(new Map());
  const [rsvpBusy, setRsvpBusy] = useState(false);
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ time: "", address: "", instructions: "" });
  const [editBusy, setEditBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const userId = claims?.sub ?? "";
  const admin = claims ? isAdminClaim(claims) : false;
  const canModerate = admin || membership?.role === "leader";

  async function refresh() {
    if (!chapterId || !date) return;
    try {
      setMeeting(await api.getMeeting(chapterId, date));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load this meeting");
    }
  }

  useEffect(() => {
    if (!chapterId) return;
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch(() => {});
    // A signed-out visitor (public browsing/shared meeting link) has no
    // membership to check - GET .../membership stays authenticated-only,
    // so calling it here would just 401.
    if (token) {
      api
        .getMyMembership(chapterId)
        .then(setMembership)
        .catch(() => setMembership(null));
    }
  }, [chapterId, token]);

  useEffect(() => {
    refresh();
  }, [chapterId, date]);

  useEffect(() => {
    if (!token) return;
    api
      .listTopicCatalog()
      .then((catalog) =>
        setTopicsByName(new Map(catalog.map((t) => [t.name.trim().toLowerCase(), t]))),
      )
      .catch(() => {});
  }, [token]);

  async function handleToggleRsvp() {
    if (!chapterId || !date || !meeting) return;
    setRsvpBusy(true);
    setError(null);
    try {
      if (meeting.rsvped) {
        await api.cancelRsvp(chapterId, date);
      } else {
        const firstEver = await isFirstEverRsvp();
        await api.rsvp(chapterId, date);
        if (firstEver) {
          // First RSVP ever -> back to Home's "Get Started" checklist, which
          // now shows step 3 done (same pattern as ChapterChat.tsx's
          // first-group join).
          navigate("/");
          return;
        }
      }
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update your RSVP");
    } finally {
      setRsvpBusy(false);
    }
  }

  async function handleShare() {
    if (!chapterId || !date) return;
    const result = await shareLink(
      chapter ? `${chapter.name} meeting` : "Meetup",
      `${window.location.origin}/chapters/${chapterId}/meetings/${date}`,
    );
    if (result === "copied") {
      setShareStatus("copied");
      setTimeout(() => setShareStatus("idle"), 2000);
    }
  }

  function handleSignUpToJoin() {
    if (chapterId) setPostLoginChapter(chapterId);
    navigate("/login");
  }

  async function handleCancel() {
    if (!chapterId || !date) return;
    setCanceling(true);
    setError(null);
    try {
      await api.cancelMeeting(chapterId, date);
      setConfirmingCancel(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel this meeting");
    } finally {
      setCanceling(false);
    }
  }

  function handleStartEdit() {
    if (!meeting) return;
    setEditForm({
      time: meeting.time,
      address: meeting.address,
      instructions: meeting.instructions ?? "",
    });
    setEditing(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !date) return;
    setEditBusy(true);
    setError(null);
    try {
      await api.updateMeeting(chapterId, date, {
        time: editForm.time,
        address: editForm.address,
        instructions: flags.meetingInstructions ? editForm.instructions || null : undefined,
      });
      setEditing(false);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this meeting");
    } finally {
      setEditBusy(false);
    }
  }

  async function handleRate(rating: number, comment: string) {
    if (!chapterId || !date) return;
    const review = await api.submitReview(chapterId, date, rating, comment);
    setMeeting((prev) =>
      prev
        ? { ...prev, reviews: [...prev.reviews.filter((r) => r.userId !== userId), review] }
        : prev,
    );
  }

  if (!meeting) {
    return (
      <div className="page">
        {error ? <p className="error">{error}</p> : <p className="loading">Loading&hellip;</p>}
      </div>
    );
  }

  const isPast = meeting.date < new Date().toISOString().slice(0, 10);
  const topicName = meeting.materialized ? meeting.topic : null;
  const catalogTopic = topicName ? topicsByName.get(topicName.trim().toLowerCase()) : undefined;
  // No topic of its own - fall back to the chapter's weekly topic for that
  // week (meeting.effectiveTopic, set server-side) instead of "TBD".
  const topic = topicName
    ? { imageUrl: catalogTopic?.imageUrl ?? null, description: catalogTopic?.description ?? null, jumpOffQuestions: catalogTopic?.jumpOffQuestions ?? null }
    : meeting.effectiveTopic;
  const displayTopicName = topicName ?? meeting.effectiveTopic?.text ?? null;

  return (
    <div className="page">
      {chapterId && (
        <Link
          className="link-btn"
          to={`/chapters/${chapterId}`}
          style={{ display: "inline-block", marginBottom: 16 }}
        >
          &larr; {chapter?.name ?? "Back to group"}
        </Link>
      )}

      <h2>{formatFullDate(meeting.date)}</h2>
      <p className="muted">
        {formatTime12h(meeting.time)} &middot; {meeting.rsvpCount} RSVP
        {meeting.rsvpCount === 1 ? "" : "s"}
      </p>

      {meeting.status === "canceled" && (
        <div className="admin-panel" style={{ borderColor: "var(--danger)" }}>
          <p style={{ margin: 0, color: "var(--danger)", fontWeight: 700 }}>
            This meeting has been canceled.
          </p>
        </div>
      )}

      <div className="location-card">
        <div className="location-map">
          <iframe
            title={`Map for ${meeting.address}`}
            src={`https://www.google.com/maps?q=${encodeURIComponent(meeting.address)}&output=embed`}
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>
        <div className="location-info">
          <strong>{meeting.address}</strong>
          <GoogleMapsLink address={meeting.address} />
          {chapter?.meetingInstructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {chapter.meetingInstructions}
            </p>
          )}
          {meeting.instructions && (
            <p className="hint" style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>
              {meeting.instructions}
            </p>
          )}
        </div>
      </div>

      <div className="admin-panel">
        <h3>Topic</h3>
        <p>{displayTopicName ?? "TBD"}</p>
        {topic?.imageUrl && (
          <img
            src={topic.imageUrl}
            alt=""
            style={{
              maxWidth: 280,
              borderRadius: "var(--radius-sm)",
              display: "block",
              marginBottom: 10,
            }}
          />
        )}
        {topic?.description && <p>{topic.description}</p>}
        {topic?.jumpOffQuestions && (
          <div>
            <strong>Jump-Off Questions</strong>
            <p style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>{topic.jumpOffQuestions}</p>
          </div>
        )}
      </div>

      {!isPast && meeting.status !== "canceled" && (
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
          {token ? (
            <button className="btn" onClick={handleToggleRsvp} disabled={rsvpBusy}>
              {meeting.rsvped ? "Leave" : "Join"}
            </button>
          ) : (
            <button className="btn" onClick={handleSignUpToJoin}>
              Sign up or log in to join
            </button>
          )}
          <button className="btn outline" onClick={handleShare}>
            {shareStatus === "copied" ? "Link copied!" : "Share"}
          </button>
          {canModerate && !editing && (
            <button className="btn outline" onClick={handleStartEdit}>
              Edit meeting
            </button>
          )}
          {canModerate && (
            <button
              className="mute-btn"
              style={{ color: "var(--danger)" }}
              onClick={() => setConfirmingCancel(true)}
            >
              Cancel this meeting
            </button>
          )}
        </div>
      )}
      {isPast && (
        <button className="btn outline" onClick={handleShare}>
          {shareStatus === "copied" ? "Link copied!" : "Share"}
        </button>
      )}

      {editing && (
        <form onSubmit={handleSaveEdit} className="inline-form" style={{ marginTop: 12 }}>
          <input
            type="time"
            value={editForm.time}
            onChange={(e) => setEditForm((f) => ({ ...f, time: e.target.value }))}
            required
          />
          <input
            placeholder="Address"
            value={editForm.address}
            onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
            required
          />
          {flags.meetingInstructions && (
            <input
              placeholder="Meeting instructions (optional)"
              value={editForm.instructions}
              onChange={(e) => setEditForm((f) => ({ ...f, instructions: e.target.value }))}
            />
          )}
          <button className="btn" type="submit" disabled={editBusy}>
            {editBusy ? "Saving…" : "Save"}
          </button>
          <button
            className="mute-btn"
            type="button"
            onClick={() => setEditing(false)}
            disabled={editBusy}
          >
            Cancel
          </button>
        </form>
      )}

      {isPast && meeting.status !== "canceled" && canModerate && (
        <div className="admin-panel">
          <h3>Attendance &amp; Group Photo</h3>
          {/* Keyed by what's saved so a refresh after Save re-seeds the
              form from the server's copy. */}
          <MeetingReportForm
            key={`${meeting.materialized}-${meeting.materialized ? meeting.attendanceCount : ""}`}
            meeting={meeting}
            onSaved={refresh}
          />
        </div>
      )}

      {isPast && meeting.status !== "canceled" && (
        <div className="admin-panel">
          <h3>Rate &amp; Review</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            {meeting.materialized && meeting.attendanceCount !== null
              ? `${meeting.attendanceCount} attended`
              : "Attendance not reported"}
          </p>
          {meeting.materialized && meeting.photoUrl && (
            <img
              src={meeting.photoUrl}
              alt="Meeting group photo"
              style={{
                maxWidth: "100%",
                display: "block",
                marginBottom: 14,
                borderRadius: "var(--radius-md)",
              }}
            />
          )}
          <MeetingReviewSection
            reviews={meeting.reviews}
            userId={userId}
            canReview={meeting.rsvped}
            onRate={handleRate}
            donationUrl={flags.donations ? (chapter?.donationUrl ?? null) : null}
          />
        </div>
      )}

      {error && <p className="error">{error}</p>}

      <ConfirmDialog
        open={confirmingCancel}
        message="Cancel this meeting? Everyone who RSVP'd will be notified."
        confirmLabel={canceling ? "Canceling…" : "Cancel Meeting"}
        danger
        busy={canceling}
        onConfirm={handleCancel}
        onCancel={() => setConfirmingCancel(false)}
      />
    </div>
  );
}
