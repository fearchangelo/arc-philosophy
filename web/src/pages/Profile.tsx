import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, uploadPhoto } from "../lib/api";
import { decodeClaims, getIdToken } from "../lib/auth";
import { initials } from "../lib/initials";
import { LanguagePicker } from "../components/LanguagePicker";
import { signOut } from "../lib/signOut";
import { downloadJson, exportFilename } from "../lib/personalData";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { flagForCountryName } from "../lib/countryCodes";
import type { ChapterSummary, PastMeeting } from "../lib/types";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";
import { useSuspended } from "../lib/suspension";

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
  // A suspended account (lib/suspension.ts) keeps this page - the form,
  // its data and Sign out - without the groups and meetings around it,
  // which it can no longer see.
  const suspended = useSuspended();

  const emptyProfileForm = { firstName: "", lastName: "", email: "" };
  const [profileForm, setProfileForm] = useState(emptyProfileForm);
  const [savedProfileForm, setSavedProfileForm] = useState(emptyProfileForm);
  const [phone, setPhone] = useState<string | null>(null);
  const [profilePictureUrl, setProfilePictureUrl] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileSaved, setProfileSaved] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);

  const displayName = [profileForm.firstName, profileForm.lastName].filter(Boolean).join(" ");
  const profileDirty =
    profileForm.firstName !== savedProfileForm.firstName ||
    profileForm.lastName !== savedProfileForm.lastName;

  const [myChapters, setMyChapters] = useState<ChapterSummary[] | null>(null);
  const [leaderChapterIds, setLeaderChapterIds] = useState<Set<string>>(new Set());
  const [past, setPast] = useState<Array<PastMeeting & { chapterName: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  usePageLoading((!myChapters || !past) && !error);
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
      if (suspended) {
        setMyChapters([]);
        setPast([]);
        return;
      }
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
        setError(err instanceof Error ? err.message : t("profile.couldNotLoad"));
      }
    }
    load();
  }, [suspended]);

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
      setProfileError(err instanceof Error ? err.message : t("profile.couldNotSave"));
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
      setProfileError(err instanceof Error ? err.message : t("common.couldNotUploadPhoto"));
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

  // GDPR: a member's own copy of everything the app holds about them, and
  // erasure on request (api/src/privacy/personal-data.ts).
  async function handleExport() {
    setExporting(true);
    setDataError(null);
    try {
      downloadJson(await api.exportMyData(), exportFilename(displayName || "member"));
    } catch (err) {
      setDataError(err instanceof Error ? err.message : t("privacy.couldNotExport"));
    } finally {
      setExporting(false);
    }
  }

  async function handleDeleteAccount() {
    setDeleting(true);
    setDataError(null);
    try {
      await api.deleteMyAccount();
      // The sign-in account is gone; this just clears the session here.
      await signOut();
    } catch (err) {
      setDataError(err instanceof Error ? err.message : t("privacy.couldNotDelete"));
      setDeleting(false);
      setConfirmingDelete(false);
    }
  }

  return (
    <>
      {onboarding && (
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "32px 28px 0" }}>
          <h2>{t("profile.onboardingTitle")}</h2>
          <p className="hint" style={{ marginTop: -8 }}>
            {t("profile.onboardingIntro")}
          </p>
        </div>
      )}
      {suspended && (
        <div style={{ maxWidth: 980, margin: "0 auto", padding: "32px 28px 0" }}>
          <p className="error" style={{ margin: 0 }}>
            {t("suspended.profileNote")} <Link to="/">{t("suspended.details")}</Link>
          </p>
        </div>
      )}
      <div
        className="profile-layout"
        style={showContent ? undefined : { justifyContent: "center" }}
      >
        <aside className="profile-card">
          <div className="profile-identity">
            <h3>{displayName || t("nav.yourProfile")}</h3>
            {profilePictureUrl ? (
              <img className="profile-avatar" src={profilePictureUrl} alt={t("nav.yourProfile")} />
            ) : (
              <div className="profile-avatar-placeholder" aria-hidden="true">
                {initials(displayName || "?")}
              </div>
            )}
            <label className="change-photo" style={{ cursor: "pointer" }}>
              {uploading ? t("common.uploading") : t("profile.changePhoto")}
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
              {t("profile.firstName")}
              <input
                value={profileForm.firstName}
                onChange={(e) => setProfileForm((f) => ({ ...f, firstName: e.target.value }))}
                required
                className="profile-field-input"
              />
            </label>
            <label className="profile-field-label">
              {t("profile.lastName")}
              <input
                value={profileForm.lastName}
                onChange={(e) => setProfileForm((f) => ({ ...f, lastName: e.target.value }))}
                required
                className="profile-field-input"
              />
            </label>
            {profileForm.email && (
              <div className="profile-field-label">
                {t("auth.email")}
                <span className="profile-field-value">{profileForm.email}</span>
              </div>
            )}
            {phone && (
              <label className="profile-field-label">
                {t("profile.phone")}
                <input value={phone} disabled className="profile-field-input" />
              </label>
            )}
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn" type="submit" disabled={savingProfile} style={{ flex: 1 }}>
                {savingProfile ? t("common.saving") : t("common.save")}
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
                  {t("common.cancel")}
                </button>
              )}
            </div>
            {profileSaved && (
              <p className="hint" style={{ margin: 0 }}>
                {t("common.saved")}
              </p>
            )}
            {profileError && <p className="error">{profileError}</p>}
          </form>

          {!onboarding && !suspended && (
            <div className="profile-stats">
              <div>
                <div className="num">{myChapters?.length ?? "—"}</div>
                <div className="label">{t("nav.groups")}</div>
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
                <div className="label">{t("profile.meetingsAttended")}</div>
              </div>
            </div>
          )}

          <div className="language-divider">
            <LanguagePicker />
          </div>

          {!onboarding && (
            <button
              type="button"
              className="btn outline"
              style={{ width: "100%", marginTop: 18 }}
              onClick={() => void signOut()}
            >
              {t("profile.signOut")}
            </button>
          )}

          {!onboarding && (
            <div style={{ marginTop: 24, paddingTop: 18, borderTop: "1px solid var(--line)" }}>
              <h4 style={{ margin: "0 0 4px" }}>{t("privacy.yourData")}</h4>
              <p className="hint" style={{ margin: "0 0 12px" }}>
                {t("privacy.yourDataHint")} <Link to="/privacy">{t("legal.privacy")}</Link>
              </p>
              <button
                type="button"
                className="btn outline"
                style={{ width: "100%" }}
                onClick={handleExport}
                disabled={exporting}
              >
                {exporting ? t("common.loading") : t("privacy.download")}
              </button>
              <button
                type="button"
                className="link-btn"
                style={{ display: "block", margin: "14px auto 0", color: "var(--danger)" }}
                onClick={() => setConfirmingDelete(true)}
              >
                {t("privacy.deleteAccount")}
              </button>
              {dataError && <p className="error">{dataError}</p>}
            </div>
          )}
        </aside>

        {showContent && (
          <div className="profile-content">
            {showWelcome && (
              <div className="admin-panel">
                <h3 style={{ marginTop: 0 }}>{t("profile.welcome")}</h3>
                <p style={{ margin: 0 }}>{t("profile.welcomeText")}</p>
              </div>
            )}
            {error && <p className="error">{error}</p>}

            {ledChapters.length > 0 && (
              <>
                <h3>
                  {t("roles.facilitator")}
                  <span className="section-count">{ledChapters.length}</span>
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
      <ConfirmDialog
        open={confirmingDelete}
        message={t("privacy.deleteConfirm")}
        confirmLabel={deleting ? t("privacy.deleting") : t("privacy.deleteForever")}
        danger
        busy={deleting}
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmingDelete(false)}
      />
    </>
  );
}
