import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { initials } from "../lib/initials";
import { signOut } from "../lib/signOut";
import { flagForCountryName } from "../lib/countryCodes";
import { FilterSummary } from "../components/FilterSummary";
import { MeetingLinkRow } from "../components/MeetingLinkRow";
import { StarRating } from "../components/StarRating";
import type { ChapterSummary, PastMeeting } from "../lib/types";

interface UpcomingRsvp {
  chapterId: string;
  chapterName: string;
  country: string;
  date: string;
  time: string;
  rsvpCount: number;
}

export function Profile() {
  const token = getIdToken();
  const userId = token ? decodeClaims(token).sub : "";
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // Set by PhoneLogin.tsx on a phone/OTP account's first-ever sign-in -
  // that flow has no name claim to fall back on (unlike Google
  // federation), so this nudges toward setting one instead of silently
  // leaving the account as "Member" everywhere. Never blocks navigation -
  // just a prompt, not a gate.
  const showWelcome = searchParams.get("welcome") === "1";
  // Set by Home.tsx's "Get Started" step 1 link - shows only the profile
  // card itself (no groups/meetings/history, none of which exist yet for
  // a brand-new account anyway) and returns to Home right after a
  // successful save instead of staying on this page.
  const onboarding = searchParams.get("onboarding") === "1";

  const emptyProfileForm = { firstName: "", lastName: "", email: "" };
  const [profileForm, setProfileForm] = useState(emptyProfileForm);
  const [savedProfileForm, setSavedProfileForm] = useState(emptyProfileForm);
  const [phone, setPhone] = useState<string | null>(null);
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);

  const displayName = [profileForm.firstName, profileForm.lastName].filter(Boolean).join(" ");
  const profileDirty =
    profileForm.firstName !== savedProfileForm.firstName ||
    profileForm.lastName !== savedProfileForm.lastName ||
    profileForm.email !== savedProfileForm.email;

  const [myChapters, setMyChapters] = useState<ChapterSummary[] | null>(null);
  const [leaderChapterIds, setLeaderChapterIds] = useState<Set<string>>(new Set());
  const [upcoming, setUpcoming] = useState<UpcomingRsvp[] | null>(null);
  const [past, setPast] = useState<Array<PastMeeting & { chapterName: string }> | null>(null);
  const [pastExpanded, setPastExpanded] = useState(false);
  const [pastFrom, setPastFrom] = useState("");
  const [pastTo, setPastTo] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getMyProfile().then((p) => {
      const form = { firstName: p.firstName, lastName: p.lastName, email: p.email };
      setProfileForm(form);
      setSavedProfileForm(form);
      setPhone(p.phone);
      setProfilePictureUrl(p.profilePictureUrl);
    });
  }, []);

  useEffect(() => {
    async function load() {
      try {
        const [chapterIds, allChapters, leaderIds] = await Promise.all([
          api.getMyMemberships(),
          api.listChapters(),
          api.getMyLeaderships(),
        ]);
        setLeaderChapterIds(new Set(leaderIds));

        const byId = new Map(allChapters.map((c) => [c.id, c]));
        const mine = chapterIds
          .map((id) => byId.get(id))
          .filter((c): c is ChapterSummary => Boolean(c));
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
                country: c.country,
                date: m.date,
                time: m.time,
                rsvpCount: m.rsvpCount,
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

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileError(null);
    setProfileSaved(false);
    try {
      await api.updateMyProfile(profileForm);
      setSavedProfileForm(profileForm);
      setProfileSaved(true);
      if (onboarding) {
        navigate("/");
        return;
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : "Could not save your profile");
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

  const ledChapters = myChapters?.filter((c) => leaderChapterIds.has(c.id)) ?? [];
  const memberChapters = myChapters?.filter((c) => !leaderChapterIds.has(c.id)) ?? [];

  const PAST_PREVIEW_COUNT = 3;
  const filteredPast = (past ?? []).filter((m) => {
    if (pastFrom && m.date < pastFrom) return false;
    if (pastTo && m.date > pastTo) return false;
    return true;
  });
  const visiblePast = pastExpanded ? filteredPast : filteredPast.slice(0, PAST_PREVIEW_COUNT);

  return (
    <>
      {onboarding && (
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "32px 28px 0" }}>
          <h2>Welcome to Practical Philosophy!</h2>
          <p className="hint" style={{ marginTop: -8 }}>
            Let&rsquo;s begin by setting up your profile information:
          </p>
        </div>
      )}
      <div className="profile-layout">
        <aside className="profile-card">
          <div className="profile-identity">
            <h3>{displayName || "Your Profile"}</h3>
            {profilePictureUrl ? (
              <img className="profile-avatar" src={profilePictureUrl} alt="Your profile" />
            ) : (
              <div className="profile-avatar-placeholder" aria-hidden="true">
                {initials(displayName || "?")}
              </div>
            )}
            <label className="change-photo" style={{ cursor: "pointer" }}>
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

          <form
            onSubmit={handleSaveProfile}
            style={{ marginTop: 18, display: "flex", flexDirection: "column", gap: 12 }}
          >
            <label className="profile-field-label">
              First Name
              <input
                value={profileForm.firstName}
                onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                required
                className="profile-field-input"
              />
            </label>
            <label className="profile-field-label">
              Last Name
              <input
                value={profileForm.lastName}
                onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                required
                className="profile-field-input"
              />
            </label>
            <label className="profile-field-label">
              Email
              <input
                type="email"
                value={profileForm.email}
                onChange={(e) => setProfileForm((f) => ({ ...f, email: e.target.value }))}
                required
                className="profile-field-input"
              />
            </label>
            {phone && (
              <label className="profile-field-label">
                Phone
                <input value={phone} disabled className="profile-field-input" />
              </label>
            )}
            <p className="hint" style={{ margin: 0 }}>
              Your e-mail and phone number won&rsquo;t be shown to other users.
            </p>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn" type="submit" disabled={savingProfile} style={{ flex: 1 }}>
                {savingProfile ? "Saving…" : "Save"}
              </button>
              {profileDirty && (
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    setProfileForm(savedProfileForm);
                    setProfileError(null);
                  }}
                >
                  Cancel
                </button>
              )}
            </div>
            {profileSaved && (
              <p style={{ fontSize: 12, color: "var(--muted)", margin: 0 }}>Saved.</p>
            )}
            {profileError && <p className="error">{profileError}</p>}
          </form>

          {!onboarding && (
            <div className="profile-stats">
              <div>
                <div className="num">{myChapters?.length ?? "—"}</div>
                <div className="label">Groups</div>
              </div>
              <div>
                {/* A review is this app's only per-user attendance signal (see
                  api/src/meetings/reviews-repo.ts's submitReview) - one review
                  per (meeting, user), ever, so this count already equals
                  Membership.meetingsAttended summed across every chapter,
                  with no extra API call needed. */}
                <div className="num">
                  {past?.filter((m) => m.reviews.some((r) => r.userId === userId)).length ?? "—"}
                </div>
                <div className="label">Meetings Attended</div>
              </div>
            </div>
          )}

          {!onboarding && (
            <button
              type="button"
              className="btn outline"
              style={{ width: "100%", marginTop: 18 }}
              onClick={() => void signOut()}
            >
              Sign out
            </button>
          )}
        </aside>

        {!onboarding && (
          <div className="profile-content">
            {showWelcome && (
              <div className="admin-panel">
                <h3 style={{ marginTop: 0 }}>Welcome!</h3>
                <p style={{ margin: 0 }}>
                  Please enter your first name, last name, and email (and, if you&rsquo;d like, a
                  photo) so other members can recognize you in chat and the roster.
                </p>
              </div>
            )}
            {error && <p className="error">{error}</p>}

            {!myChapters && <p className="loading">Loading&hellip;</p>}
            {myChapters && myChapters.length === 0 && (
              <>
                <h3>Your Groups</h3>
                <ul className="chapter-list" style={{ marginBottom: 32 }}>
                  <li className="link-row" style={{ borderStyle: "dashed" }}>
                    <Link to="/chapters" style={{ textDecoration: "none" }}>
                      Browse all groups to join one
                    </Link>
                  </li>
                </ul>
              </>
            )}

            {ledChapters.length > 0 && (
              <>
                <h3>
                  Facilitator<span className="section-count">{ledChapters.length}</span>
                </h3>
                <ul className="chapter-list" style={{ marginBottom: 32 }}>
                  {ledChapters.map((c) => (
                    <li key={c.id} className="link-row">
                      <Link to={`/chapters/${c.id}`}>
                        {flagForCountryName(c.country)} {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}

            {memberChapters.length > 0 && (
              <>
                <h3>
                  Member<span className="section-count">{memberChapters.length}</span>
                </h3>
                <ul className="chapter-list" style={{ marginBottom: 32 }}>
                  {memberChapters.map((c) => (
                    <li key={c.id} className="link-row">
                      <Link to={`/chapters/${c.id}`}>
                        {flagForCountryName(c.country)} {c.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </>
            )}

            <h3>Upcoming Meetings You&rsquo;re Attending</h3>
            {!upcoming && <p className="loading">Loading&hellip;</p>}
            {upcoming && (
              <ul className="chapter-list" style={{ marginBottom: 32 }}>
                {upcoming.map((m) => (
                  <MeetingLinkRow
                    key={`${m.chapterId}-${m.date}`}
                    chapterId={m.chapterId}
                    chapterName={m.chapterName}
                    country={m.country}
                    date={m.date}
                    time={m.time}
                    rsvpCount={m.rsvpCount}
                  />
                ))}
                {upcoming.length === 0 && <li>No upcoming RSVPs.</li>}
              </ul>
            )}

            <h3>Meeting History</h3>
            {/* Labeled From/To fields in the shared .form-grid style - bare
                date inputs render as blank, unlabeled boxes on iPhone.
                Only shown once there's history to filter. */}
            {past && past.length > 0 && (
              <div className="form-grid" style={{ marginBottom: 16 }}>
                <div className="form-pair">
                  <label>
                    From
                    <input
                      type="date"
                      value={pastFrom}
                      onChange={(e) => setPastFrom(e.target.value)}
                    />
                  </label>
                  <label>
                    To
                    <input type="date" value={pastTo} onChange={(e) => setPastTo(e.target.value)} />
                  </label>
                </div>
              </div>
            )}
            {past && past.length > 0 && (
              <FilterSummary
                shown={filteredPast.length}
                total={past.length}
                active={Boolean(pastFrom || pastTo)}
                onClear={() => {
                  setPastFrom("");
                  setPastTo("");
                }}
                noun="meetings"
              />
            )}
            {!past && <p className="loading">Loading&hellip;</p>}
            {past && (
              <>
                <ul className="chapter-list">
                  {visiblePast.map((m) => (
                    <PastMeetingRow
                      key={`${m.chapterId}-${m.date}`}
                      meeting={m}
                      userId={userId}
                      onRate={handleRate}
                    />
                  ))}
                  {past.length === 0 && (
                    <li>No past meetings yet. They&rsquo;ll show up here after your first one.</li>
                  )}
                  {past.length > 0 && filteredPast.length === 0 && (
                    <li>No past meetings between these dates.</li>
                  )}
                </ul>
                {filteredPast.length > PAST_PREVIEW_COUNT && !pastExpanded && (
                  <button
                    className="mute-btn"
                    onClick={() => setPastExpanded(true)}
                    style={{ marginTop: 12 }}
                  >
                    +{filteredPast.length - PAST_PREVIEW_COUNT} more
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </>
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
    <li className="stack-row">
      <div className="meeting-row-header">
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
            placeholder="Share your thoughts (visible to the whole group)"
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
