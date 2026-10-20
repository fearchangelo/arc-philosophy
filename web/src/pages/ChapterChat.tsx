import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import {
  decodeClaims,
  getIdToken,
  isAdmin as isAdminClaim,
  setPostLoginChapter,
  SIGN_IN_PATH,
} from "../lib/auth";
import { firstNameLastInitial, initials } from "../lib/initials";
import { localizedPath, shareLink } from "../lib/share";
import { publicUrl } from "../lib/platform";
import { ChapterMembersPanel } from "../components/ChapterMembersPanel";
import { FacilitatorsPanel } from "../components/FacilitatorsPanel";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { MeetingScheduleSummary } from "../components/MeetingScheduleSummary";
import { PastMeetingsPanel } from "../components/PastMeetingsPanel";
import { TopicBanner } from "../components/TopicBanner";
import { LineIcon } from "../components/LineIcon";
import { UpcomingMeetingsList } from "../components/UpcomingMeetingsList";
import { renderMarkdown } from "../lib/renderMarkdown";
import { useFeatureFlags } from "../lib/useFeatureFlags";
import type { Chapter, ChatMessage, Meeting, Membership } from "../lib/types";
import { locale, roleLabel, t, tn } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

// Short polling, not a WebSocket - a deliberate cost/ops tradeoff (see
// docs/PLAN.md's Stack section). 5s keeps the chat feeling responsive
// without hammering the API; revisit this interval if usage at the
// largest (5,000-member) chapters proves it wrong.
const POLL_INTERVAL_MS = 5000;

// What the API sends for a deleted message, applied locally right away
// (the moderator's own delete, or a deletion picked up by a poll).
function asDeleted(m: ChatMessage): ChatMessage {
  return {
    ...m,
    senderId: "",
    senderName: "",
    senderProfilePictureUrl: null,
    text: "",
    deleted: true,
  };
}

// The --avatar-N colors in index.css.
const AVATAR_COUNT = 6;

// A stable, deterministic color per sender (not random) so the same person
// always gets the same avatar color across polls/reloads.
function avatarColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return `var(--avatar-${Math.abs(hash) % AVATAR_COUNT})`;
}

export function ChapterChat() {
  const { chapterId } = useParams<{ chapterId: string }>();
  const navigate = useNavigate();
  const flags = useFeatureFlags();
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [membershipChecked, setMembershipChecked] = useState(false);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [confirmingLeave, setConfirmingLeave] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [deletingMessage, setDeletingMessage] = useState<ChatMessage | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  // The message being edited in place (its id and the draft text).
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [draft, setDraft] = useState("");
  const [selfMuted, setSelfMuted] = useState(false);
  // Set while the chat reloads after toggling "only show Facilitator/
  // Admin messages" - the log shows a spinner and the checkbox is locked
  // until the new list is in. The ref lets the 5s poll stand aside
  // meanwhile, so it can't append to a list that's being replaced.
  const [reloadingChat, setReloadingChat] = useState(false);
  const [nextMeetingDate, setNextMeetingDate] = useState<string | null>(null);
  const reloadingRef = useRef(false);
  const [mutedSenders, setMutedSenders] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{ userId: string; name: string } | null>(null);
  const [reportReason, setReportReason] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportDone, setReportDone] = useState(false);
  const [previewMeetings, setPreviewMeetings] = useState<Meeting[] | null>(null);
  const [shareStatus, setShareStatus] = useState<"idle" | "shared" | "copied">("idle");
  const cursor = useRef<string | undefined>(undefined);
  const logRef = useRef<HTMLDivElement>(null);

  const token = getIdToken();
  const claims = token ? decodeClaims(token) : null;
  const admin = claims ? isAdminClaim(claims) : false;
  const userId = claims?.sub ?? "";
  const canModerate = admin || membership?.role === "leader";
  // Admins can already view/moderate any chapter without being a member
  // (the backend's requireMember/senderRoleFor both bypass for admins) -
  // this only gates the join prompt below for everyone else.
  const canView = admin || membership !== null;

  useEffect(() => {
    if (!chapterId) return;
    // A signed-out visitor (public browsing - see infra/lib/constructs/
    // api.ts's publicRoutes) has no membership to check at all - calling
    // this would just 401 (GET .../membership stays authenticated-only),
    // so skip it entirely rather than let request()'s 401 handling treat
    // a plain anonymous page view as an expired session.
    if (!token) {
      setMembership(null);
      setMembershipChecked(true);
    } else {
      // A read-only status check, NOT a join - visiting a chapter no
      // longer silently enrolls you in it (a real reported bug: an Admin
      // who'd only ever clicked into a chapter to look around turned up
      // as a member of it, with no way to tell why). Joining is now the
      // explicit handleJoin() action below.
      api
        .getMyMembership(chapterId)
        .then((m) => {
          setMembership(m);
          setMembershipChecked(true);
        })
        .catch((err: unknown) => {
          if (err instanceof ApiError && err.status === 404) {
            setMembership(null);
            setMembershipChecked(true);
          } else {
            setError(err instanceof Error ? err.message : String(err));
          }
        });
    }
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(String(err)));
  }, [chapterId, token]);

  useEffect(() => {
    // Only needed for the public/non-member gate view below - a full
    // member gets the real thing (MeetingsPanel) once canView is true.
    if (!chapterId || canView) return;
    api
      .listMeetings(chapterId)
      .then(setPreviewMeetings)
      .catch(() => setPreviewMeetings([]));
  }, [chapterId, canView]);

  useEffect(() => {
    if (!chapterId || !canView) return;
    let cancelled = false;

    async function poll() {
      if (reloadingRef.current) return;
      try {
        const page = await api.listMessages(chapterId!, cursor.current);
        if (cancelled) return;
        if (page.messages.length > 0) {
          setMessages((prev) => [...prev, ...page.messages]);
          cursor.current = page.nextCursor;
        }
        // Messages edited or deleted since they were loaded come back as
        // they are now: swap each in (or drop it, when its author deleted
        // it). Only touches the list when something actually changed, so
        // the scroll-to-bottom effect doesn't fire on every poll.
        const changed = new Map((page.changed ?? []).map((c) => [c.id, c]));
        if (changed.size > 0) {
          setMessages((prev) => {
            const differs = prev.some((m) => {
              const c = changed.get(m.id);
              return c && (c.removed || c.text !== m.text || c.deleted !== m.deleted);
            });
            if (!differs) return prev;
            return prev
              .filter((m) => !changed.get(m.id)?.removed)
              .map((m) => changed.get(m.id) ?? m);
          });
        }
      } catch (err) {
        // One failed poll is usually just a dropped connection (the
        // browser's bare "TypeError: Failed to fetch" - a phone switching
        // networks or waking from the background) and the next poll 5s
        // later picks up where this left off, so it isn't worth a
        // permanent error on the page. Only a real API error is shown.
        if (!cancelled && err instanceof ApiError) setError(err.message);
      }
      if (!cancelled) setMessagesLoaded(true);
    }

    poll();
    const timer = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [chapterId, canView]);

  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight });
  }, [messages]);

  async function saveEdit() {
    if (!chapterId || !editing) return;
    setEditBusy(true);
    try {
      const updated = await api.editMessage(chapterId, editing.id, editing.text);
      setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
      setEditing(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setEditBusy(false);
    }
  }

  async function confirmDeleteMessage() {
    if (!chapterId || !deletingMessage) return;
    setDeleteBusy(true);
    try {
      await api.deleteMessage(chapterId, deletingMessage.id);
      const { id, senderId } = deletingMessage;
      // Your own message is gone for everyone; someone else's (a
      // moderator's delete) becomes the placeholder.
      setMessages((prev) =>
        senderId === userId
          ? prev.filter((m) => m.id !== id)
          : prev.map((m) => (m.id === id ? asDeleted(m) : m)),
      );
      setDeletingMessage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDeleteBusy(false);
    }
  }

  async function handleJoin() {
    if (!chapterId) return;
    setJoining(true);
    setError(null);
    try {
      // Checked before joining, not after - once the join lands this
      // chapter is already in the list, so "was this their first ever"
      // couldn't be told apart from "just joined their second" afterward.
      const hadNoGroupsYet = (await api.getMyMemberships()).length === 0;
      const newMembership = await api.joinChapter(chapterId);
      setMembership(newMembership);
      if (hadNoGroupsYet) {
        // Back to Home's "Get Started" checklist (same pattern as step
        // 1's Save) - step 3 ("Join a meeting") is what leads them to
        // /chapters/:chapterId/welcome from there, not this join itself.
        navigate("/");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotJoin"));
    } finally {
      setJoining(false);
    }
  }

  async function handleShare() {
    if (!chapterId || !chapter) return;
    const result = await shareLink(
      chapter.name,
      publicUrl(localizedPath(`/chapters/${chapterId}`)),
    );
    if (result === "copied") {
      setShareStatus("copied");
      setTimeout(() => setShareStatus("idle"), 2000);
    }
  }

  function handleSignUpToJoin() {
    if (chapterId) setPostLoginChapter(chapterId);
    navigate(SIGN_IN_PATH);
  }

  const leaveWarning =
    membership?.role === "leader" ? t("group.leaveConfirmLeader") : t("group.leaveConfirm");

  async function confirmLeave() {
    if (!chapterId) return;
    setLeaving(true);
    setError(null);
    try {
      await api.leaveChapter(chapterId);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotLeave"));
      setConfirmingLeave(false);
    } finally {
      setLeaving(false);
    }
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !draft.trim()) return;
    try {
      await api.postMessage(chapterId, draft);
      setDraft("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotSend"));
    }
  }

  async function toggleSelfMute() {
    if (!chapterId) return;
    const next = !selfMuted;
    reloadingRef.current = true;
    setReloadingChat(true);
    try {
      await api.setSelfMute(chapterId, next);
      setSelfMuted(next);
      const page = await api.listMessages(chapterId);
      setMessages(page.messages);
      cursor.current = page.nextCursor;
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotUpdateMutePref"));
    } finally {
      reloadingRef.current = false;
      setReloadingChat(false);
    }
  }

  async function toggleChapterMode() {
    if (!chapterId || !chapter) return;
    const next = chapter.mode === "open" ? "announcement-only" : "open";
    try {
      await api.setChapterMode(chapterId, next);
      setChapter({ ...chapter, mode: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotChangeMode"));
    }
  }

  async function handleMute(senderId: string) {
    if (!chapterId) return;
    const nextMuted = !mutedSenders.has(senderId);
    try {
      await api.muteMember(chapterId, senderId, nextMuted);
      setMutedSenders((prev) => {
        const next = new Set(prev);
        if (nextMuted) next.add(senderId);
        else next.delete(senderId);
        return next;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("group.couldNotUpdateMute"));
    }
  }

  async function handleSubmitReport(e: React.FormEvent) {
    e.preventDefault();
    if (!chapterId || !reportTarget || !reportReason.trim()) return;
    setReportBusy(true);
    setReportError(null);
    try {
      await api.reportMember(chapterId, reportTarget.userId, reportReason);
      setReportTarget(null);
      setReportReason("");
      setReportDone(true);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : t("group.couldNotSubmitReport"));
    } finally {
      setReportBusy(false);
    }
  }

  // Both branches below read `chapter` (and the non-member one reads
  // `canView`, which depends on `membershipChecked`) - rendering before
  // either resolves is exactly the "bit by bit" glitch this guards
  // against: a "Group" placeholder heading that pops to the real name a
  // beat later, or the Join/Share actions flashing in after the fact.
  // Both fetches already run in parallel (the effect above), so this
  // gate adds no extra round trip - it just holds the first paint until
  // they're both back.
  // The group's header - same visual identity as MeetingDetail.tsx's
  // (md-* classes): photo card, big title, icon rows for where / when /
  // who, the main action, icon action tiles, then the description.
  // "preview" is a not-yet-member's view (Join/sign up), "member" the
  // full page (Leave, Edit for Facilitators).
  function renderHero(mode: "preview" | "member") {
    if (!chapter) return null;
    // The group page shows the logo; the group photo (the members'
    // picture) belongs to its meetings (MeetingDetail.tsx).
    const heroImage = chapter.logoUrl ?? chapter.groupPhotoUrl;
    const place = [chapter.city, chapter.stateProvince, chapter.country].filter(Boolean).join(", ");
    const mapsUrl = chapter.defaultMeetingAddress
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(chapter.defaultMeetingAddress)}`
      : null;
    const share = (
      <button type="button" className="md-tile" onClick={handleShare}>
        <LineIcon name="share" />
        <span>
          {shareStatus === "copied"
            ? t("common.linkCopied")
            : mode === "member"
              ? t("group.inviteFriends")
              : t("common.share")}
        </span>
      </button>
    );
    const donate = flags.donations && chapter.donationUrl && (
      <a className="md-tile" href={chapter.donationUrl} target="_blank" rel="noreferrer">
        <LineIcon name="heart" />
        <span>{t("group.donate")}</span>
      </a>
    );
    return (
      <>
        <BackLink to="/chapters" />
        {heroImage && (
          <div className="md-hero">
            <img src={heroImage} alt={t("group.logoAlt", { name: chapter.name })} />
          </div>
        )}
        <h2 className="md-title">{chapter.name}</h2>

        <div className="md-rows">
          {mapsUrl ? (
            <a className="md-row" href={mapsUrl} target="_blank" rel="noreferrer">
              <span className="md-row-icon">
                <LineIcon name="pin" />
              </span>
              <div className="md-row-text">
                {chapter.defaultMeetingLocationName ? (
                  <>
                    <strong>{chapter.defaultMeetingLocationName}</strong>
                    <span>{chapter.defaultMeetingAddress}</span>
                  </>
                ) : (
                  <>
                    <strong>{chapter.defaultMeetingAddress}</strong>
                    <span>{place}</span>
                  </>
                )}
              </div>
            </a>
          ) : (
            <div className="md-row">
              <span className="md-row-icon">
                <LineIcon name="pin" />
              </span>
              <div className="md-row-text">
                <strong>{place}</strong>
              </div>
            </div>
          )}
          {/* Tapping the schedule opens the group's Meetings screen on its
              next meeting. */}
          {chapterId && (
            <Link
              className="md-row"
              to={`/chapters/${chapterId}/meetings${nextMeetingDate ? `?date=${nextMeetingDate}` : ""}`}
            >
              <span className="md-row-icon">
                <LineIcon name="calendar" />
              </span>
              <div className="md-row-text md-schedule">
                <MeetingScheduleSummary chapterId={chapterId} onNextMeeting={setNextMeetingDate} />
              </div>
            </Link>
          )}
          <div className="md-row">
            <span className="md-row-icon">
              <LineIcon name="people" />
            </span>
            <div className="md-row-text">
              <strong>{tn("groups.members", chapter.memberCount)}</strong>
            </div>
          </div>
        </div>

        {mode === "preview" ? (
          <div className="md-primary">
            {token ? (
              <button className="btn" onClick={handleJoin} disabled={joining}>
                {joining ? t("group.joining") : t("group.join")}
              </button>
            ) : (
              <button className="btn" onClick={handleSignUpToJoin}>
                {t("group.signUpToJoin")}
              </button>
            )}
          </div>
        ) : (
          // membershipChecked && !membership, not just !membership - before
          // the check resolves this would otherwise flash "Join Group" for
          // every member for a moment. Shown regardless of canView (i.e.
          // even to Admins, who can view/moderate without being a member):
          // an Admin who leaves a group is otherwise stuck with no way back
          // in, since canView never gates them into the preview everyone
          // else sees this same button in.
          membershipChecked &&
          !membership && (
            <div className="md-primary">
              <button className="btn" onClick={handleJoin} disabled={joining}>
                {joining ? t("group.joining") : t("group.join")}
              </button>
            </div>
          )
        )}

        <div className="md-tiles">
          {mode === "member" && canModerate && chapterId && (
            <Link className="md-tile" to={`/chapters/${chapterId}/edit`}>
              <LineIcon name="edit" />
              <span>{t("group.edit")}</span>
            </Link>
          )}
          {mode === "member" && canModerate && chapterId && (
            <Link className="md-tile" to={`/chapters/${chapterId}/contact`}>
              <LineIcon name="mail" />
              <span>{t("inbox.contactMembers")}</span>
            </Link>
          )}
          {mode === "member" && membership && !canModerate && chapterId && (
            <Link className="md-tile" to={`/inbox/new?chapterId=${chapterId}`}>
              <LineIcon name="mail" />
              <span>{t("inbox.messageFacilitators")}</span>
            </Link>
          )}
          {share}
          {donate}
          {mode === "member" && membership && (
            <button
              type="button"
              className="md-tile danger"
              onClick={() => setConfirmingLeave(true)}
              disabled={leaving}
            >
              <LineIcon name="leave" />
              <span>{leaving ? t("group.leaving") : t("group.leave")}</span>
            </button>
          )}
        </div>

        {chapter.description && (
          <section className="md-section">
            <div
              className="chapter-description md-group-description"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(chapter.description) }}
            />
          </section>
        )}
        {mode === "preview" && !token && <p className="muted">{t("group.signUpToView")}</p>}
      </>
    );
  }

  usePageLoading(
    (!chapter || !membershipChecked || (canView ? !messagesLoaded : !previewMeetings)) && !error,
  );
  if (!chapter || !membershipChecked) {
    return (
      <div className="page">
        {error ? (
          <p className="error">{error}</p>
        ) : (
          <p className="loading">{t("common.loading")}</p>
        )}
      </div>
    );
  }

  if (chapterId && membershipChecked && !canView) {
    return (
      <div className="page md-page">
        {renderHero("preview")}

        {chapterId && <TopicBanner chapterId={chapterId} />}

        <div className="admin-panel">
          <h3>{t("nav.upcomingMeetings")}</h3>
          <UpcomingMeetingsList
            meetings={previewMeetings}
            chapterId={chapterId!}
            canModerate={false}
          />
        </div>

        {/* Signed-in visitors see who runs the group before joining. */}
        {token && chapterId && <FacilitatorsPanel chapterId={chapterId} />}

        {error && <p className="error">{error}</p>}
      </div>
    );
  }

  return (
    <div className="page md-page">
      {renderHero("member")}

      {/* App Notes: lead with the meeting itself (topic, jump-off points,
          next session date/time/location) above the fold, not the
          Leaders/Members roster - moved below both panels now. */}
      {chapterId && <TopicBanner chapterId={chapterId} />}
      {/* The group's upcoming meetings have their own screen
          (ChapterMeetings.tsx) - a date strip, the selected meeting and
          RSVP - with Facilitators' scheduling tools there too. */}
      {chapterId && (
        <Link className="admin-panel cm-entry" to={`/chapters/${chapterId}/meetings`}>
          <LineIcon name="calendar" />
          <span>
            <strong>{t("nav.upcomingMeetings")}</strong>
            <span className="hint">{t("meetings.seeDatesAndRsvp")}</span>
          </span>
          <svg viewBox="0 0 24 24" aria-hidden="true" className="cm-guide-chevron">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </Link>
      )}
      {canModerate && chapterId && <ChapterMembersPanel chapterId={chapterId} admin={admin} />}
      {!canModerate && chapterId && <FacilitatorsPanel chapterId={chapterId} />}
      {chapterId && <PastMeetingsPanel chapterId={chapterId} />}

      <div className="admin-panel">
        <h3>{t("chat.title")}</h3>

        {canModerate && chapter && (
          <p className="muted-toggle">
            {chapter.mode === "open" ? t("chat.enabledForAll") : t("chat.limited")}{" "}
            <button className="text-btn" onClick={toggleChapterMode}>
              {chapter.mode === "open" ? t("chat.switchToAnnouncement") : t("chat.switchToOpen")}
            </button>
          </p>
        )}
        {!canModerate && chapter?.mode === "announcement-only" && (
          <p className="muted-toggle">{t("chat.limitedNow")}</p>
        )}

        <label className="muted-toggle">
          <input
            type="checkbox"
            checked={selfMuted}
            onChange={toggleSelfMute}
            disabled={reloadingChat}
          />{" "}
          {t("chat.onlyLeaderMessages")}
        </label>

        <div className="chat-log" ref={logRef}>
          {reloadingChat && <p className="loading">{t("common.loading")}</p>}
          {(reloadingChat ? [] : messages).map((m) => {
            // senderName was added after chat launched - messages written
            // before that migration have no such field in DynamoDB (it's
            // not backfilled), so this can genuinely be undefined for real
            // historical data. Rendering that crashed the entire page (a
            // real reported bug: avatarColor()/.charAt() on undefined threw
            // "undefined is not an object", taking down everything since
            // there was no per-message error isolation) - falling back to
            // the sender's role keeps old messages displayable.
            const senderName = m.senderName || roleLabel(m.senderRole);
            if (m.deleted) {
              return (
                <div className="chat-message deleted" key={m.id}>
                  <div className="avatar anonymous" aria-hidden="true">
                    <LineIcon name="person" />
                  </div>
                  <div className="bubble">
                    <div className="meta">{new Date(m.sentAt).toLocaleTimeString(locale())}</div>
                    <div className="text">{t("chat.deletedByModerator")}</div>
                  </div>
                </div>
              );
            }
            return (
              <div className="chat-message" key={m.id}>
                {m.senderProfilePictureUrl ? (
                  <img className="avatar" src={m.senderProfilePictureUrl} alt="" />
                ) : (
                  <div
                    className="avatar"
                    style={{ background: avatarColor(senderName) }}
                    aria-hidden="true"
                  >
                    {initials(senderName)}
                  </div>
                )}
                <div className="bubble">
                  <div className="meta">
                    {/* Last initial only in chat, not the full name - App
                        Notes: "preventing stalkers". The avatar's initials
                        and its color, and a report's stored target name,
                        stay keyed off the real full name so a Facilitator/
                        Admin reviewing a report still knows exactly who
                        was reported. */}
                    <strong>{firstNameLastInitial(senderName)}</strong>
                    {m.senderRole !== "member" && ` · ${roleLabel(m.senderRole)}`} &middot;{" "}
                    {new Date(m.sentAt).toLocaleTimeString(locale())}
                    {m.editedAt && ` · ${t("chat.edited")}`}
                  </div>
                  {/* Always their own line under the name, never squeezed
                      in beside the time. */}
                  {(canModerate ||
                    m.senderId === userId ||
                    (flags.reporting && m.senderId !== userId)) && (
                    <div className="chat-actions">
                      {m.senderId === userId && editing?.id !== m.id && (
                        <button
                          className="text-btn"
                          onClick={() => setEditing({ id: m.id, text: m.text })}
                        >
                          {t("common.edit")}
                        </button>
                      )}
                      {canModerate && m.senderRole === "member" && (
                        <button className="text-btn" onClick={() => handleMute(m.senderId)}>
                          {mutedSenders.has(m.senderId) ? t("chat.unmute") : t("chat.mute")}
                        </button>
                      )}
                      {(canModerate || m.senderId === userId) && (
                        <button className="text-btn" onClick={() => setDeletingMessage(m)}>
                          {t("common.delete")}
                        </button>
                      )}
                      {flags.reporting && m.senderId !== userId && (
                        <button
                          className="text-btn"
                          onClick={() => {
                            setReportTarget({ userId: m.senderId, name: senderName });
                            setReportError(null);
                          }}
                        >
                          {t("chat.report")}
                        </button>
                      )}
                    </div>
                  )}
                  {editing?.id === m.id ? (
                    <form
                      className="chat-edit"
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveEdit();
                      }}
                    >
                      <input
                        value={editing.text}
                        onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                        maxLength={2000}
                        autoFocus
                      />
                      <button
                        className="btn"
                        type="submit"
                        disabled={editBusy || !editing.text.trim()}
                      >
                        {editBusy ? t("common.saving") : t("common.save")}
                      </button>
                      <button
                        className="btn outline"
                        type="button"
                        onClick={() => setEditing(null)}
                      >
                        {t("common.cancel")}
                      </button>
                    </form>
                  ) : (
                    <div className="text">{m.text}</div>
                  )}
                </div>
              </div>
            );
          })}
          {!reloadingChat && messages.length === 0 && (
            <p className="muted">{t("chat.noMessages")}</p>
          )}
        </div>

        <form className="chat-form" onSubmit={handleSend}>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={t("chat.placeholder")}
            maxLength={2000}
          />
          <button className="btn" type="submit">
            {t("chat.send")}
          </button>
        </form>
      </div>
      {error && <p className="error">{error}</p>}
      {reportDone && <p className="hint">{t("chat.reportSent")}</p>}

      <ConfirmDialog
        open={deletingMessage !== null}
        message={
          deletingMessage?.senderId === userId
            ? t("chat.deleteOwnConfirm")
            : t("chat.deleteConfirm")
        }
        confirmLabel={deleteBusy ? t("common.deleting") : t("common.delete")}
        danger
        busy={deleteBusy}
        onConfirm={confirmDeleteMessage}
        onCancel={() => setDeletingMessage(null)}
      />

      <ConfirmDialog
        open={confirmingLeave}
        message={leaveWarning}
        confirmLabel={leaving ? t("group.leaving") : t("group.leave")}
        danger
        busy={leaving}
        onConfirm={confirmLeave}
        onCancel={() => setConfirmingLeave(false)}
      />

      {reportTarget && (
        <div className="modal-backdrop" onClick={() => setReportTarget(null)}>
          <div
            className="modal-card"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ marginTop: 0 }}>{t("chat.reportName", { name: reportTarget.name })}</h3>
            <form
              onSubmit={handleSubmitReport}
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <textarea
                placeholder={t("chat.whatHappened")}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                rows={4}
                required
              />
              {reportError && <p className="error">{reportError}</p>}
              <div style={{ display: "flex", gap: 10 }}>
                <button className="btn danger" type="submit" disabled={reportBusy}>
                  {reportBusy ? t("common.sending") : t("chat.sendReport")}
                </button>
                <button
                  className="btn outline"
                  type="button"
                  onClick={() => setReportTarget(null)}
                  disabled={reportBusy}
                >
                  {t("common.cancel")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
