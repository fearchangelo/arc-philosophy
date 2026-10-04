import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { initials } from "../lib/initials";
import { signOut } from "../lib/signOut";
import { flagForCountryName } from "../lib/countryCodes";
import type { ChapterSummary, PastMeeting } from "../lib/types";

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
    profileForm.lastName !== savedProfileForm.lastName;

  const [myChapters, setMyChapters] = useState<ChapterSummary[] | null>(null);
  const [leaderChapterIds, setLeaderChapterIds] = useState<Set<string>>(new Set());
  const [past, setPast] = useState<Array<PastMeeting & { chapterName: string }> | null>(null);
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

        // Only for the "Meetings Attended" stat below.
        const pastByChapter = await Promise.all(mine.map((c) => api.listPastMeetings(c.id)));

        const pastFlattened: Array<PastMeeting & { chapterName: string }> = [];
        mine.forEach((c, i) => {
          for (const m of pastByChapter[i]) pastFlattened.push({ ...m, chapterName: c.name });
        });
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
      // Email is shown, not edited (see the form below) - only the name.
      await api.updateMyProfile({
        firstName: profileForm.firstName,
        lastName: profileForm.lastName,
      });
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

  const ledChapters = myChapters?.filter((c) => leaderChapterIds.has(c.id)) ?? [];
  // The right-hand column only has a job left for a Facilitator (the
  // groups they lead), a first-sign-in welcome, or an error - a plain
  // Member's groups live on ChapterDirectory.tsx, and their meetings on
  // Home/My Meetings. Without it the card sits centered on its own.
  const showContent = !onboarding && (showWelcome || Boolean(error) || ledChapters.length > 0);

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
      <div
        className="profile-layout"
        style={showContent ? undefined : { justifyContent: "center" }}
      >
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
            {profileForm.email && (
              <div className="profile-field-label">
                Email
                <span className="profile-field-value">{profileForm.email}</span>
              </div>
            )}
            {phone && (
              <label className="profile-field-label">
                Phone
                <input value={phone} disabled className="profile-field-input" />
              </label>
            )}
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

        {showContent && (
          <div className="profile-content">
            {showWelcome && (
              <div className="admin-panel">
                <h3 style={{ marginTop: 0 }}>Welcome!</h3>
                <p style={{ margin: 0 }}>
                  Please enter your first and last name (and, if you&rsquo;d like, a photo) so other
                  members can recognize you in chat and the roster.
                </p>
              </div>
            )}
            {error && <p className="error">{error}</p>}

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
          </div>
        )}
      </div>
    </>
  );
}
