import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, INBOX_CHANGED_EVENT } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin } from "../lib/auth";
import { flagForCountryName } from "../lib/countryCodes";
import { formatMeetingDate, formatTime12h } from "../lib/formatMeeting";
import type { AnnouncementAudience, Chapter, ChapterSummary, Membership } from "../lib/types";
import { MarkdownEditor } from "../components/MarkdownEditor";
import { t, tn } from "../i18n";
import { BackLink } from "../components/BackLink";
import { usePageLoading } from "../lib/pageReady";

type AudienceType = AnnouncementAudience["type"];
type RsvpStatus = "yes" | "no" | "waitlist" | "none";

const DAY_CHOICES = [7, 14, 30, 60, 90, 180, 365];

// A Facilitator's (or Admin's) message to some or all of a group's
// members (POST /chapters/{id}/announcements) - lands in each one's
// Inbox and pushes to their phone. Without a :chapterId (the Inbox's
// "Contact members" button) it first asks which group.
export function ContactMembers() {
  const { chapterId } = useParams<{ chapterId: string }>();
  return chapterId ? <ContactForm key={chapterId} chapterId={chapterId} /> : <PickGroup />;
}

function PickGroup() {
  const [groups, setGroups] = useState<ChapterSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = getIdToken();
  const admin = token ? isAdmin(decodeClaims(token)) : false;

  usePageLoading(!groups && !error);
  useEffect(() => {
    Promise.all([admin ? Promise.resolve(null) : api.getMyLeaderships(), api.listChapters()])
      .then(([ids, all]) => setGroups(ids ? all.filter((c) => ids.includes(c.id)) : all))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [admin]);

  return (
    <div className="page">
      <BackLink to="/inbox" />
      <h2>{t("inbox.contactMembers")}</h2>
      {error && <p className="error">{error}</p>}
      {groups && groups.length === 0 && <p className="muted">{t("inbox.noGroupsToContact")}</p>}
      {groups && groups.length > 0 && (
        <ul className="chapter-list">
          {groups.map((g) => {
            const flag = flagForCountryName(g.country);
            return (
              <li key={g.id}>
                <Link to={`/chapters/${g.id}/contact`} style={{ flex: 1, textDecoration: "none" }}>
                  <strong>
                    {flag ? `${flag} ` : ""}
                    {g.name}
                  </strong>
                </Link>
                <span className="distance">{tn("inbox.members", g.memberCount ?? 0)}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function ContactForm({ chapterId }: { chapterId: string }) {
  const navigate = useNavigate();
  // ?to=userId,userId - "Message" from a member's popup or the RSVP list's
  // selection: starts on "A custom list" with those people ticked.
  const [params] = useSearchParams();
  const preselected = (params.get("to") ?? "").split(",").filter(Boolean);
  const [chapter, setChapter] = useState<Chapter | null>(null);
  const [myName, setMyName] = useState("");
  const [meetingDates, setMeetingDates] = useState<Array<{ date: string; time: string }> | null>(
    null,
  );
  const [members, setMembers] = useState<Membership[] | null>(null);
  const [type, setType] = useState<AudienceType>(preselected.length > 0 ? "custom" : "all");
  const [days, setDays] = useState(30);
  const [meetingDate, setMeetingDate] = useState("");
  const [statuses, setStatuses] = useState<RsvpStatus[]>(["yes"]);
  const [picked, setPicked] = useState<string[]>(preselected);
  const [memberFilter, setMemberFilter] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  usePageLoading((!chapter || !meetingDates) && !error);
  useEffect(() => {
    api
      .getChapter(chapterId)
      .then(setChapter)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
    api
      .getMyProfile()
      .then((p) => setMyName(p.displayName))
      .catch(() => {});
    // Upcoming meetings first, then the recent past ones - either can be
    // the "RSVP status to a given event" meeting.
    Promise.all([
      api.listMeetings(chapterId).catch(() => []),
      api.listPastMeetings(chapterId).catch(() => []),
    ]).then(([upcoming, past]) => {
      const list = [...upcoming, ...past.slice(0, 10)].map((m) => ({ date: m.date, time: m.time }));
      setMeetingDates(list);
      setMeetingDate((current) => current || list[0]?.date || "");
    });
  }, [chapterId]);

  // The roster, only once "A custom list" needs it.
  useEffect(() => {
    if (type !== "custom" || members) return;
    api
      .listMembers(chapterId)
      .then((list) =>
        setMembers([...list].sort((a, b) => (a.userName ?? "").localeCompare(b.userName ?? ""))),
      )
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)));
  }, [type, members, chapterId]);

  const audience: AnnouncementAudience | null = useMemo(() => {
    switch (type) {
      case "all":
      case "leadership":
        return { type };
      case "custom":
        return picked.length > 0 ? { type, userIds: picked } : null;
      case "active":
      case "inactive":
        return { type, days };
      case "rsvp":
        return meetingDate && statuses.length > 0 ? { type, date: meetingDate, statuses } : null;
    }
  }, [type, days, picked, meetingDate, statuses]);

  // How many people the current choice reaches - recounted as it changes.
  useEffect(() => {
    setCount(null);
    if (!audience) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .previewAnnouncement(chapterId, audience)
        .then((r) => !cancelled && setCount(r.count))
        .catch(() => {});
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chapterId, audience]);

  function toggleStatus(status: RsvpStatus) {
    setStatuses((prev) =>
      prev.includes(status) ? prev.filter((s) => s !== status) : [...prev, status],
    );
  }

  function togglePicked(userId: string) {
    setPicked((prev) =>
      prev.includes(userId) ? prev.filter((id) => id !== userId) : [...prev, userId],
    );
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    if (!audience) return;
    setSending(true);
    setError(null);
    try {
      const { threadId } = await api.sendAnnouncement(chapterId, { subject, body, audience });
      window.dispatchEvent(new Event(INBOX_CHANGED_EVENT));
      navigate(`/inbox/${encodeURIComponent(threadId)}`, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("inbox.couldNotSend"));
      setSending(false);
    }
  }

  if (!chapter) {
    return <div className="page">{error && <p className="error">{error}</p>}</div>;
  }

  const flag = flagForCountryName(chapter.country);
  const filteredMembers = (members ?? []).filter((m) =>
    (m.userName ?? "").toLowerCase().includes(memberFilter.trim().toLowerCase()),
  );

  const option = (value: AudienceType, label: React.ReactNode, hint?: string) => (
    <label className="contact-option">
      <input
        type="radio"
        name="audience"
        checked={type === value}
        onChange={() => setType(value)}
      />
      <span>
        <strong>{label}</strong>
        {hint && <span className="hint">{hint}</span>}
      </span>
    </label>
  );

  return (
    <div className="page">
      <BackLink to={`/chapters/${chapterId}`} />
      <h2>
        {t("inbox.contactMembersIn", { group: chapter.name })} {flag}
      </h2>

      <div className="contact-group">
        {chapter.logoUrl ? (
          <img src={chapter.logoUrl} alt="" />
        ) : (
          <span className="contact-group-placeholder" aria-hidden="true">
            {flag || "Φ"}
          </span>
        )}
        <span>
          <strong>{chapter.name}</strong>
          <span className="hint">{tn("inbox.members", chapter.memberCount)}</span>
        </span>
      </div>

      <form className="form-grid" onSubmit={handleSend}>
        <div className="form-field contact-from">
          <span>
            {t("inbox.from")} <strong>{myName}</strong>
          </span>
        </div>

        <fieldset className="contact-audience">
          <legend>{t("inbox.sendTo")}</legend>
          {option("all", t("inbox.audienceAll"), t("inbox.audienceAllHint"))}
          {option("leadership", t("inbox.audienceLeadership"), t("inbox.audienceLeadershipHint"))}
          {option("custom", t("inbox.audienceCustom"), t("inbox.audienceCustomHint"))}
          {type === "custom" && (
            <div className="contact-sub">
              <input
                placeholder={t("inbox.searchMembers")}
                value={memberFilter}
                onChange={(e) => setMemberFilter(e.target.value)}
              />
              <div className="contact-member-list">
                {!members && <p className="hint">{t("common.loading")}</p>}
                {filteredMembers.map((m) => (
                  <label key={m.userId} className="contact-check">
                    <input
                      type="checkbox"
                      checked={picked.includes(m.userId)}
                      onChange={() => togglePicked(m.userId)}
                    />
                    {m.userName ?? t("inbox.memberFallback")}
                  </label>
                ))}
              </div>
            </div>
          )}
          {option("active", t("inbox.audienceActive"))}
          {option("inactive", t("inbox.audienceInactive"))}
          {(type === "active" || type === "inactive") && (
            <div className="contact-sub">
              <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
                {DAY_CHOICES.map((d) => (
                  <option key={d} value={d}>
                    {tn("inbox.days", d)}
                  </option>
                ))}
              </select>
              <p className="hint" style={{ margin: 0 }}>
                {t("inbox.activityHint")}
              </p>
            </div>
          )}
          {option("rsvp", t("inbox.audienceRsvp"))}
          {type === "rsvp" && (
            <div className="contact-sub">
              {meetingDates && meetingDates.length === 0 ? (
                <p className="hint">{t("inbox.noMeetings")}</p>
              ) : (
                <select value={meetingDate} onChange={(e) => setMeetingDate(e.target.value)}>
                  {meetingDates?.map((m) => (
                    <option key={m.date} value={m.date}>
                      {formatMeetingDate(m.date)} · {formatTime12h(m.time)}
                    </option>
                  ))}
                </select>
              )}
              {(
                [
                  ["yes", t("inbox.rsvpYes")],
                  ["no", t("inbox.rsvpNo")],
                  ["waitlist", t("inbox.rsvpWaitlist")],
                  ["none", t("inbox.rsvpNone")],
                ] as Array<[RsvpStatus, string]>
              ).map(([status, label]) => (
                <label key={status} className="contact-check">
                  <input
                    type="checkbox"
                    checked={statuses.includes(status)}
                    onChange={() => toggleStatus(status)}
                  />
                  {label}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <label>
          {t("inbox.subject")}
          <input
            value={subject}
            maxLength={150}
            required
            onChange={(e) => setSubject(e.target.value)}
          />
        </label>
        <div className="form-field">
          {t("inbox.message")}
          <MarkdownEditor value={body} onChange={setBody} rows={10} required />
        </div>

        {audience && count !== null && (
          <p className="hint" style={{ margin: 0 }}>
            {tn("inbox.willReach", count)}
          </p>
        )}
        {error && <p className="error">{error}</p>}
        <button
          className="btn"
          type="submit"
          disabled={sending || !audience || count === 0 || !subject.trim() || !body.trim()}
        >
          {sending ? t("inbox.sending") : t("inbox.send")}
        </button>
      </form>
    </div>
  );
}
