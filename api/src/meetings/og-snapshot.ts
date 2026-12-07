import { listChapters, getChapter } from "../chapters/repo.js";
import {
  cleanDescription,
  ogConfigured,
  publishChapterOgSnapshot,
  writeOgPage,
} from "../chapters/og-snapshot.js";
import { listTopics } from "../topic-catalog/repo.js";
import { getEffectiveTopic } from "../topics/repo.js";
import { topicWeekId } from "../topics/week.js";
import { listUpcomingMeetings } from "./repo.js";
import type { Chapter, MeetingOrVirtual, TopicCatalogEntry } from "../types.js";
import { localizedKey, OG_LANGUAGES, OG_STRINGS, type OgLanguage } from "../i18n/og.js";

// The meeting-link counterpart of chapters/og-snapshot.ts: a shared
// /chapters/<id>/meetings/<date> link (MeetingDetail.tsx's Share button,
// pasted into WhatsApp) previews as that meeting - date, time, group,
// topic, place, and an image - instead of the generic app card. Same
// mechanism: a crawlable copy of index.html with Open Graph tags, written
// to the exact bucket key CloudFront serves for that path.
//
// Most meetings are recurring occurrences with no stored item, so there's
// no single "this meeting now exists" moment to hook. Instead a chapter's
// whole upcoming list is (re)written whenever something that shows up in
// the preview changes (handler.ts: schedule, meeting create/edit/cancel,
// chapter edit, topic override/publish), plus daily by the reminder job,
// which also picks up dates newly entering the upcoming window, and right
// after the Sunday weekly-topic publish (a second schedule on that job -
// refreshing all ~100 chapters doesn't fit inside the publish request's
// 10s API timeout). Past meetings keep their last snapshot.

// "6:30 PM" in English, "18:30" in German - the meeting's own wall-clock
// time, formatted as UTC so it never shifts.
function formatTime(time: string, locale: string): string {
  const [h, m] = time.split(":").map(Number);
  return new Date(Date.UTC(1970, 0, 1, h, m)).toLocaleTimeString(locale, {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
}

// "Thu, Oct 8" - the date is a plain YYYY-MM-DD in the chapter's own local
// calendar, so it's formatted as UTC to avoid shifting a day.
function formatDate(date: string, locale: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString(locale, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

export function meetingOgPage(
  chapter: Pick<Chapter, "name" | "logoUrl" | "groupPhotoUrl">,
  meeting: Pick<MeetingOrVirtual, "date" | "time" | "address" | "status"> & {
    imageUrl?: string | null;
  },
  topic: { name: string; imageUrl: string | null } | null,
  lang: OgLanguage = "en",
): { title: string; description: string; image: string | null } {
  const s = OG_STRINGS[lang];
  const when = `${formatDate(meeting.date, s.locale)} · ${formatTime(meeting.time, s.locale)}`;
  const canceled = meeting.status === "canceled";
  const title = `${canceled ? s.canceledPrefix : ""}${chapter.name} · ${when}`;
  const parts = canceled
    ? [s.canceledDescription]
    : [
        topic ? s.topic(topic.name) : s.topicOnSunday,
        // No address: a link preview is public, and where a group meets
        // is for signed-in users only (meetings/hide-location.ts).
        s.tapToRsvp,
      ];
  return {
    title,
    description: cleanDescription(parts.filter(Boolean).join(" ")),
    // The meeting's own picture if a Leader set one, else the group photo
    // (the members' picture), else the logo, else the topic's - same
    // priority as MeetingDetail.tsx's heroImage, so a shared link's
    // preview matches what the page itself shows once you tap through.
    image: meeting.imageUrl ?? chapter.groupPhotoUrl ?? chapter.logoUrl ?? topic?.imageUrl ?? null,
  };
}

// The meeting's own topic (matched against the catalog for its image)
// wins; otherwise whatever topic is live for that meeting's week.
async function topicFor(
  chapterId: string,
  meeting: MeetingOrVirtual,
  catalog: TopicCatalogEntry[],
): Promise<{ name: string; imageUrl: string | null } | null> {
  const own = meeting.materialized ? meeting.topic?.trim() : undefined;
  if (own) {
    const entry = catalog.find((t) => t.name.trim().toLowerCase() === own.toLowerCase());
    return { name: own, imageUrl: entry?.imageUrl ?? null };
  }
  const weekly = await getEffectiveTopic(
    chapterId,
    topicWeekId(new Date(`${meeting.date}T00:00:00Z`)),
  );
  return weekly ? { name: weekly.text, imageUrl: weekly.imageUrl || null } : null;
}

async function writeMeeting(
  chapter: Chapter,
  meeting: MeetingOrVirtual,
  catalog: TopicCatalogEntry[],
): Promise<void> {
  const topic = await topicFor(chapter.id, meeting, catalog);
  await Promise.all(
    OG_LANGUAGES.map((lang) =>
      writeOgPage(
        localizedKey(`chapters/${chapter.id}/meetings/${meeting.date}`, lang),
        meetingOgPage(chapter, meeting, topic, lang),
        lang,
      ),
    ),
  );
}

// Every upcoming meeting of one chapter, plus optionally one meeting the
// upcoming list no longer includes (a just-canceled one, so its link
// previews as canceled). Best-effort like publishChapterOgSnapshot: logs
// and swallows errors, never failing the request that triggered it.
export async function publishMeetingOgSnapshots(
  chapterOrId: Chapter | string,
  extra?: MeetingOrVirtual,
  catalog?: TopicCatalogEntry[],
): Promise<void> {
  if (!ogConfigured()) return;
  try {
    const chapter = typeof chapterOrId === "string" ? await getChapter(chapterOrId) : chapterOrId;
    if (!chapter) return;
    const [upcoming, topics] = await Promise.all([
      listUpcomingMeetings(chapter.id, chapter.timezone),
      catalog ?? listTopics(),
    ]);
    const meetings = extra ? [...upcoming.filter((m) => m.date !== extra.date), extra] : upcoming;
    await Promise.all(meetings.map((m) => writeMeeting(chapter, m, topics)));
  } catch (err) {
    console.error(
      "publishMeetingOgSnapshots failed",
      typeof chapterOrId === "string" ? chapterOrId : chapterOrId.id,
      err,
    );
  }
}

// Every active chapter - the reminder job's daily run and its Sunday
// post-topic-publish run. One chapter at a time to keep S3/DynamoDB
// request bursts small; the catalog is loaded once for all of them.
export async function publishAllMeetingOgSnapshots(): Promise<number> {
  if (!ogConfigured()) return 0;
  const [chapters, catalog] = await Promise.all([listChapters(), listTopics()]);
  const active = chapters.filter((c) => c.status !== "inactive");
  for (const summary of active) {
    const chapter = await getChapter(summary.id);
    if (!chapter) continue;
    // The group's own link preview too - otherwise only rewritten on a
    // group edit, so this keeps it current with the template.
    await publishChapterOgSnapshot(chapter);
    await publishMeetingOgSnapshots(chapter, undefined, catalog);
  }
  return active.length;
}
