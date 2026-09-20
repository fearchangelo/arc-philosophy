import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { StarRating } from "../components/StarRating";
import type { ChapterSummary, PastMeeting, TopicCatalogEntry } from "../lib/types";

interface UpcomingRsvp {
  chapterId: string;
  chapterName: string;
  date: string;
  time: string;
  address: string;
  topic: string | null;
}

export function Profile() {
  const token = getIdToken();
  const userId = token ? decodeClaims(token).sub : "";
  const [searchParams] = useSearchParams();
  // Set by PhoneLogin.tsx on a phone/OTP account's first-ever sign-in -
  // that flow has no name claim to fall back on (unlike Google
  // federation), so this nudges toward setting one instead of silently
  // leaving the account as "Member" everywhere. Never blocks navigation -
  // just a prompt, not a gate.
  const showWelcome = searchParams.get("welcome") === "1";

  const [displayName, setDisplayName] = useState("");
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  const [myChapters, setMyChapters] = useState<ChapterSummary[] | null>(null);
  const [upcoming, setUpcoming] = useState<UpcomingRsvp[] | null>(null);
  const [past, setPast] = useState<Array<PastMeeting & { chapterName: string }> | null>(null);
  const [topicsByName, setTopicsByName] = useState<Map<string, TopicCatalogEntry>>(new Map());
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getMyProfile().then((p) => {
      setDisplayName(p.displayName);
      setProfilePictureUrl(p.profilePictureUrl);
    });
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const [chapterIds, allChapters, catalog] = await Promise.all([
          api.getMyMemberships(),
          api.listChapters(),
          api.listTopicCatalog(),
        ]);
        setTopicsByName(new Map(catalog.map((t) => [t.name.trim().toLowerCase(), t])));

        const byId = new Map(allChapters.map((c) => [c.id, c]));
        const mine = chapterIds.map((id) => byId.get(id)).filter((c): c is ChapterSummary => Boolean(c));
        setMyChapters(mine);

        const [meetingsByChapter, pastByChapter] = await Promise.all([
          Promise.all(mine.map((c) => api.listMeetings(c.id))),
          Promise.all(mine.map((c) => api.listPastMeetings(c.id))),
        ]);

        const upcomingRsvps: UpcomingRsvp[] = [];
        mine.forEach((c, i) => {
          for (const m of meetingsByChapter[i]) {
            if (m.rsvped) {
              upcomingRsvps.push({
                chapterId: c.id,
                chapterName: c.name,
                date: m.date,
                time: m.time,
                address: m.address,
                topic: m.materialized ? m.topic : null,
              });
            }
          }
        });
        upcomingRsvps.sort((a, b) => a.date.localeCompare(b.date));
        setUpcoming(upcomingRsvps);

        const pastFlattened: Array<PastMeeting & { chapterName: string }> = [];
        mine.forEach((c, i) => {
          for (const m of pastByChapter[i]) pastFlattened.push({ ...m, chapterName: c.name });
        });
        pastFlattened.sort((a, b) => b.date.localeCompare(a.date));
        setPast(pastFlattened);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load your profile data");
      }
    }
    load();
  }, []);

  async function handleSaveName(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      await api.updateMyProfile({ displayName });
      setProfileSaved(true);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not save your name");
    } finally {
      setSavingProfile(false);
    }
  }

  async function handlePhotoChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setProfileError(null);
    try {
      const { uploadUrl, photoUrl } = await api.getMyProfilePhotoUploadUrl(file.type);
      await uploadPhoto(uploadUrl, file);
      await api.updateMyProfile({ profilePictureUrl: photoUrl });
      setProfilePictureUrl(photoUrl);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not upload photo");
    } finally {
      setUploading(false);
    }
  }

  async function handleRate(chapterId: string, date: string, rating: number, comment: string) {
    const review = await api.submitReview(chapterId, date, rating, comment);
    setPast(
      (prev) =>
        prev?.map((m) =>
          m.chapterId === chapterId && m.date === date
            ? { ...m, reviews: [...m.reviews.filter((r) => r.userId !== userId), review] }
            : m,
        ) ?? null,
    );
  }

  return (
    <div className="page">
      <h2>Your Profile</h2>

      {showWelcome && (
        <div className="admin-panel" style={{ marginBottom: 24 }}>
          <h3 style={{ marginTop: 0 }}>Welcome!</h3>
          <p style={{ margin: 0 }}>
            Set a display name (and, if you&rsquo;d like, a photo) so other members can recognize you in
            chat and the roster.
          </p>
        </div>
      )}

      <div className="profile-header">
        {profilePictureUrl ? (
          <img className="profile-avatar" src={profilePictureUrl} alt="Your profile" />
        ) : (
          <div className="profile-avatar-placeholder" aria-hidden="true">
            {(displayName || "?").charAt(0).toUpperCase()}
          </div>
        )}
        <label className="btn outline" style={{ cursor: "pointer" }}>
          {uploading ? "Uploading…" : "Change photo"}
          <input
            type="file"
            accept="image/jpeg,image/png"
            onChange={handlePhotoChange}
            disabled={uploading}
            style={{ display: "none" }}
          />
        </label>
      </div>

      <form onSubmit={handleSaveName} className="form-grid" style={{ marginBottom: 32 }}>
        <label>
          Display Name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
        </label>
        <button className="btn" type="submit" disabled={savingProfile}>
          {savingProfile ? "Saving…" : "Save"}
        </button>
        {profileSaved && <p style={{ fontSize: 13, color: "var(--muted)" }}>Saved.</p>}
        {profileError && <p className="error">{profileError}</p>}
      </form>

      {error && <p className="error">{error}</p>}

      <h3>Your Chapters</h3>
      {!myChapters && <p>Loading&hellip;</p>}
      {myChapters && (
        <ul className="chapter-list" style={{ marginBottom: 32 }}>
          {myChapters.map((c) => (
            <li key={c.id}>
              <Link to={`/chapters/${c.id}`}>
                {c.name} &mdash; {c.city}, {c.country}
              </Link>
            </li>
          ))}
          {myChapters.length === 0 && (
            <li>
              You haven&rsquo;t joined a chapter yet. <Link to="/chapters">Browse all chapters</Link>.
            </li>
          )}
        </ul>
      )}

      <h3>Upcoming Meetings You&rsquo;re Attending</h3>
      {!upcoming && <p>Loading&hellip;</p>}
      {upcoming && (
        <ul className="chapter-list" style={{ marginBottom: 32 }}>
          {upcoming.map((m) => (
            <UpcomingMeetingRow
              key={`${m.chapterId}-${m.date}`}
              meeting={m}
              topic={m.topic ? topicsByName.get(m.topic.trim().toLowerCase()) : undefined}
            />
          ))}
          {upcoming.length === 0 && <li>No upcoming RSVPs.</li>}
        </ul>
      )}

      <h3>Meeting History</h3>
      {!past && <p>Loading&hellip;</p>}
      {past && (
        <ul className="chapter-list">
          {past.map((m) => (
            <PastMeetingRow key={`${m.chapterId}-${m.date}`} meeting={m} userId={userId} onRate={handleRate} />
          ))}
          {past.length === 0 && <li>No past meetings yet.</li>}
        </ul>
      )}
    </div>
  );
}

function PastMeetingRow({
  meeting,
  userId,
  onRate,
}: {
  meeting: PastMeeting & { chapterName: string };
  userId: string;
  onRate: (chapterId: string, date: string, rating: number, comment: string) => Promise<void>;
}) {
  const myReview = meeting.reviews.find((r) => r.userId === userId);
  const [expanded, setExpanded] = useState(false);
  const [rating, setRating] = useState(myReview?.rating ?? 0);
  const [comment, setComment] = useState(myReview?.comment ?? "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (rating === 0) return;
    setSubmitting(true);
    setError(null);
    try {
      await onRate(meeting.chapterId, meeting.date, rating, comment);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save your review");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <li style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
      <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
        <span>
          {meeting.date} &mdash; {meeting.chapterName}
          {meeting.topic && <span className="distance"> &mdash; topic: {meeting.topic}</span>}
        </span>
        <button className="mute-btn" onClick={() => setExpanded((v) => !v)}>
          {expanded ? "Hide" : myReview ? `Your review: ${myReview.rating}★` : "Rate this meeting"}
        </button>
      </div>
      {expanded && (
        <form
          onSubmit={handleSubmit}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 8,
            fontSize: 13,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
          }}
        >
          <StarRating value={rating} onChange={setRating} />
          <textarea
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder="Share your thoughts (visible to the whole chapter)"
            rows={2}
            style={{
              padding: "8px 10px",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--radius-sm)",
              fontFamily: "inherit",
              fontSize: "inherit",
            }}
          />
          <button
            className="btn outline"
            type="submit"
            disabled={submitting || rating === 0}
            style={{ alignSelf: "flex-start" }}
          >
            {submitting ? "Saving…" : myReview ? "Update your review" : "Submit review"}
          </button>
          {error && <p className="error">{error}</p>}
        </form>
      )}
    </li>
  );
}

function UpcomingMeetingRow({
  meeting,
  topic,
}: {
  meeting: UpcomingRsvp;
  topic?: TopicCatalogEntry;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <li style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
      <button
        onClick={() => setExpanded((v) => !v)}
        style={{
          display: "flex",
          justifyContent: "space-between",
          gap: 8,
          width: "100%",
          background: "none",
          border: "none",
          padding: 0,
          font: "inherit",
          color: "inherit",
          cursor: "pointer",
          textAlign: "left",
        }}
      >
        <span>
          {meeting.date} at {meeting.time} &mdash; {meeting.chapterName}
        </span>
        <span className="distance">{meeting.topic ?? "TBD"}</span>
      </button>
      {expanded && (
        <div
          style={{
            fontSize: 13,
            background: "var(--paper)",
            border: "1px solid var(--line)",
            borderRadius: "var(--radius-sm)",
            padding: 14,
            display: "flex",
            flexDirection: "column",
            gap: 8,
          }}
        >
          <div>
            <strong>Topic:</strong> {meeting.topic ?? "TBD"}
          </div>
          {topic?.imageUrl && (
            <img
              src={topic.imageUrl}
              alt=""
              style={{ maxWidth: 200, borderRadius: "var(--radius-sm)", display: "block" }}
            />
          )}
          {topic?.description && (
            <div>
              <strong>Description:</strong> {topic.description}
            </div>
          )}
          {topic?.jumpOffQuestions && (
            <div>
              <strong>Jump-Off Questions:</strong>
              <p style={{ whiteSpace: "pre-line", margin: "4px 0 0" }}>{topic.jumpOffQuestions}</p>
            </div>
          )}
          <div>
            <strong>Address:</strong> {meeting.address}
          </div>
        </div>
      )}
    </li>
  );
}
