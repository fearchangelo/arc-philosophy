import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Chapter } from "../types.js";
import { localizedKey, OG_LANGUAGES, OG_STRINGS, type OgLanguage } from "../i18n/og.js";

const s3 = new S3Client({});
const WEB_BUCKET = process.env.WEB_BUCKET_NAME;
const WEB_URL = process.env.WEB_URL;

// A chapter's own page (web/src/pages/ChapterChat.tsx, route /chapters/:id)
// is the thing people actually share - to a friend, in a WhatsApp group, on
// a poster's QR code. Shared as a plain SPA URL it previews as nothing (no
// crawler runs the app's JS), so a Leader/Admin's link looks broken/spammy
// next to a Meetup or Facebook event link. WhatsApp/Facebook/etc. only ever
// read Open Graph tags from the *initial* HTML response, so this bakes a
// real, crawlable HTML file - not the generic SPA shell - directly into the
// web bucket at the exact key CloudFront's S3 origin resolves that path to
// (`chapters/<id>`, no extension), overriding the usual 403->index.html SPA
// fallback (web-frontend.ts) for that one path. A real visitor gets the
// same file: it's the SPA's own index.html with extra <meta> tags spliced
// in, so main.tsx boots and React Router takes over exactly as if they'd
// hit the generic shell - the OG tags are inert past that point.
//
// Regenerated on chapter create/update (handler.ts) - not built once at
// deploy time, since name/description/photo are Admin-editable and there's
// no other hook that fires when they change.
let cachedTemplate: string | null = null;

async function getIndexHtmlTemplate(): Promise<string> {
  // Cached only for this warm Lambda instance - index.html changes at most
  // once per frontend deploy, so re-fetching it on every single chapter
  // edit would be a wasted S3 round trip almost every time. A cold start
  // (which a frontend deploy doesn't itself cause, but eventually happens
  // anyway) re-fetches and picks up the new asset hashes.
  if (cachedTemplate) return cachedTemplate;
  const result = await s3.send(new GetObjectCommand({ Bucket: WEB_BUCKET, Key: "index.html" }));
  const body = await result.Body?.transformToString();
  if (!body) throw new Error("index.html template is empty");
  cachedTemplate = body;
  return cachedTemplate;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const DEFAULT_DESCRIPTION = OG_STRINGS.en.defaultDescription;

const DESCRIPTION_MAX_LENGTH = 200;

// Chapter.description is written/rendered as markdown (EditChapter.tsx's
// textarea, ChapterChat.tsx's markdown render) - multiple paragraphs,
// **bold**, emoji. Fine for the chapter page itself, but an OG/Twitter
// description is a single-line plain-text field: literal newlines inside
// a quoted HTML attribute and stray ** markers both make the WhatsApp/
// Facebook preview look broken rather than "beautiful". Strips markdown
// bold, collapses all whitespace (including the newlines) to single
// spaces, and truncates - most crawlers do their own truncation anyway,
// but only after fetching the whole thing, and a multi-paragraph blurb is
// more than any preview card actually shows.
export function cleanDescription(raw: string, fallback = DEFAULT_DESCRIPTION): string {
  const plain = raw
    .replace(/\*\*(.*?)\*\*/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return fallback;
  return plain.length > DESCRIPTION_MAX_LENGTH
    ? `${plain.slice(0, DESCRIPTION_MAX_LENGTH - 1).trimEnd()}…`
    : plain;
}

// Best-effort, and swallows its own errors (S3 hiccup, missing env in an
// environment that doesn't have the web bucket wired up) rather than
// leaving it to the caller - this is a nice-to-have link preview, not core
// chapter data, and must never fail the chapter create/update it's called
// from. Same shape as notifications/repo.ts's createNotification.
export async function publishChapterOgSnapshot(chapter: Chapter): Promise<void> {
  if (!WEB_BUCKET || !WEB_URL) return;

  try {
    await writeSnapshot(chapter);
  } catch (err) {
    console.error("publishChapterOgSnapshot failed", chapter.id, err);
  }
}

// One snapshot per app language (i18n/og.ts) - the group's own
// description is the Facilitator's text and stays as written; only the
// fallback line is translated.
async function writeSnapshot(chapter: Chapter): Promise<void> {
  await Promise.all(
    OG_LANGUAGES.map((lang) => {
      const fallback = OG_STRINGS[lang].defaultDescription;
      const description = chapter.description?.trim()
        ? cleanDescription(chapter.description, fallback)
        : fallback;
      return writeOgPage(
        localizedKey(`chapters/${chapter.id}`, lang),
        {
          title: `${chapter.name} — Practical Philosophy Network`,
          description,
          image: chapter.logoUrl ?? chapter.groupPhotoUrl ?? null,
        },
        lang,
      );
    }),
  );
}

// A snapshot outlives the frontend deploy it was copied from, so it must
// not pin that deploy's content-hashed bundle (/assets/index-<hash>.js and
// .css): a shared link would keep opening an old build of the app for as
// long as the snapshot isn't rewritten (a group's only on a group edit).
// Those tags are replaced with a tiny loader that reads the live
// index.html (no-cache - web-frontend.ts) and adds whatever bundle it
// references now. config.js and everything else in the template stay.
const LIVE_BUNDLE_LOADER = `<script type="module">
      fetch("/index.html", { cache: "no-store" })
        .then((r) => r.text())
        .then((html) => {
          const live = new DOMParser().parseFromString(html, "text/html");
          live
            .querySelectorAll('script[type="module"][src^="/assets/"], link[href^="/assets/"]')
            .forEach((el) => {
              const copy = document.createElement(el.tagName);
              for (const attr of el.attributes) copy.setAttribute(attr.name, attr.value);
              document.head.appendChild(copy);
            });
        });
    </script>`;

export function withLiveAppBundle(template: string): string {
  return template
    .replace(/<script\b[^>]*\bsrc="\/assets\/[^"]*"[^>]*>\s*<\/script>\s*/gi, "")
    .replace(/<link\b[^>]*\bhref="\/assets\/[^"]*"[^>]*>\s*/gi, "")
    .replace(/<\/head>/i, `  ${LIVE_BUNDLE_LOADER}\n  </head>`);
}

// index.html carries the app's own link preview (web/index.html) - a
// group/meeting page replaces it entirely, not adds a second set that a
// crawler might read first. Each tag may span several lines (Prettier).
export function withoutSitePreviewTags(template: string): string {
  return template
    .replace(/<meta\s+(?:property|name)="(?:og:[^"]*|twitter:[^"]*|description)"[^>]*>\s*/gi, "")
    .replace(/<!--[^>]*?link preview for the app itself[\s\S]*?-->\s*/i, "");
}

export function ogConfigured(): boolean {
  return Boolean(WEB_BUCKET && WEB_URL);
}

// Shared with meetings/og-snapshot.ts: the SPA's own index.html with Open
// Graph/Twitter tags spliced in, written to the bucket key CloudFront
// serves for that path (`key` is also the page's URL path).
export async function writeOgPage(
  key: string,
  page: { title: string; description: string; image: string | null },
  lang: OgLanguage = "en",
): Promise<void> {
  const template = await getIndexHtmlTemplate();
  const { title, description, image } = page;
  const url = `${WEB_URL}/${key}`;

  const metaTags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Practical Philosophy Network">`,
    `<meta property="og:locale" content="${OG_STRINGS[lang].ogLocale}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    image ? `<meta property="og:image" content="${escapeHtml(image)}">` : null,
    `<meta name="twitter:card" content="${image ? "summary_large_image" : "summary"}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description)}">`,
    image ? `<meta name="twitter:image" content="${escapeHtml(image)}">` : null,
  ]
    .filter((tag): tag is string => tag !== null)
    .join("\n    ");

  const html = withLiveAppBundle(withoutSitePreviewTags(template))
    .replace(/<html lang="[^"]*"/i, `<html lang="${lang}"`)
    .replace(/<title>.*?<\/title>/i, `<title>${escapeHtml(title)}</title>`)
    .replace(/<head>/i, `<head>\n    ${metaTags}`);

  await s3.send(
    new PutObjectCommand({
      Bucket: WEB_BUCKET,
      Key: key,
      Body: html,
      ContentType: "text/html; charset=utf-8",
      // Same reasoning as web-frontend.ts's index.html/config.js - this IS
      // an index.html (just per-page), so it needs the same always-
      // revalidate treatment or an edit won't show up in a fresh share for
      // a long time.
      CacheControl: "no-cache",
    }),
  );
}
