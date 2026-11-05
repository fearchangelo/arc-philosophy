import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { S3Client, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import type { Chapter } from "../types.js";

process.env.WEB_BUCKET_NAME = "web-bucket";
process.env.WEB_URL = "https://d111111abcdef8.cloudfront.net";

const { publishChapterOgSnapshot, withLiveAppBundle, withoutSitePreviewTags } =
  await import("./og-snapshot.js");

const s3Mock = mockClient(S3Client);

const TEMPLATE = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Practical Philosophy</title>
    <script src="/config.js"></script>
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`;

function baseChapter(overrides: Partial<Chapter> = {}): Chapter {
  return {
    id: "c1",
    name: "Toronto",
    city: "Toronto",
    stateProvince: "ON",
    country: "Canada",
    language: "English",
    timezone: "America/Toronto",
    logoUrl: null,
    groupPhotoUrl: null,
    lat: 43.7,
    lng: -79.4,
    mode: "chat",
    createdAt: "2026-01-01T00:00:00.000Z",
    memberCount: 5,
    status: "active",
    defaultMeetingAddress: null,
    meetingInstructions: null,
    description: null,
    donationUrl: null,
    ...overrides,
  } as Chapter;
}

// The English snapshot by default - every chapter also gets one per other
// app language, written alongside it.
function putBody(key = "chapters/c1"): string {
  const call = s3Mock.commandCalls(PutObjectCommand).find((c) => c.args[0].input.Key === key);
  return call!.args[0].input.Body as string;
}

beforeEach(() => {
  s3Mock.reset();
  s3Mock.on(GetObjectCommand).resolves({
    Body: {
      transformToString: async () => TEMPLATE,
    } as never,
  });
  s3Mock.on(PutObjectCommand).resolves({});
});

describe("publishChapterOgSnapshot", () => {
  it("writes a snapshot keyed by chapters/<id> with no file extension", async () => {
    await publishChapterOgSnapshot(baseChapter());
    const call = s3Mock
      .commandCalls(PutObjectCommand)
      .find((c) => c.args[0].input.Key === "chapters/c1")!;
    expect(call.args[0].input.Key).toBe("chapters/c1");
    expect(call.args[0].input.Bucket).toBe("web-bucket");
    expect(call.args[0].input.ContentType).toContain("text/html");
  });

  it("writes one snapshot per app language, prefixed by language except English", async () => {
    await publishChapterOgSnapshot(baseChapter());
    const keys = s3Mock.commandCalls(PutObjectCommand).map((c) => c.args[0].input.Key);
    expect(keys.sort()).toEqual(
      [
        "chapters/c1",
        "de/chapters/c1",
        "es/chapters/c1",
        "fr/chapters/c1",
        "ja/chapters/c1",
        "pt/chapters/c1",
        "zh-Hant/chapters/c1",
      ].sort(),
    );
  });

  it("localizes a non-English snapshot's fallback text, og:locale, og:url and html lang", async () => {
    await publishChapterOgSnapshot(baseChapter());
    const html = putBody("pt/chapters/c1");
    expect(html).toContain('<html lang="pt"');
    expect(html).toContain('<meta property="og:locale" content="pt_BR">');
    expect(html).toContain(
      '<meta property="og:url" content="https://d111111abcdef8.cloudfront.net/pt/chapters/c1">',
    );
    expect(html).toContain("Participe do nosso grupo de Practical Philosophy");
  });

  it("keeps the group's own description as written in every language", async () => {
    await publishChapterOgSnapshot(baseChapter({ description: "Weekly meetups downtown" }));
    expect(putBody("ja/chapters/c1")).toContain(
      '<meta property="og:description" content="Weekly meetups downtown">',
    );
  });

  it("injects og:title, og:description and og:url from the chapter", async () => {
    await publishChapterOgSnapshot(
      baseChapter({ name: "Toronto", description: "Weekly meetups downtown" }),
    );
    const html = putBody();
    expect(html).toContain('<meta property="og:title" content="Toronto — Practical Philosophy');
    expect(html).toContain('<meta property="og:description" content="Weekly meetups downtown">');
    expect(html).toContain(
      '<meta property="og:url" content="https://d111111abcdef8.cloudfront.net/chapters/c1">',
    );
  });

  it("strips markdown bold and collapses newlines/whitespace in the description", async () => {
    await publishChapterOgSnapshot(
      baseChapter({
        description:
          "🏛️ **WHAT'S PRACTICAL PHILOSOPHY ABOUT?**\nA weekly meet-up.\nAll welcome! 😎\n",
      }),
    );
    const html = putBody();
    expect(html).toContain(
      '<meta property="og:description" content="🏛️ WHAT\'S PRACTICAL PHILOSOPHY ABOUT? A weekly meet-up. All welcome! 😎">',
    );
    expect(html).not.toContain("**");
    // No raw newline inside the quoted attribute - would otherwise split
    // the tag across lines in the emitted HTML.
    const descLine = html.split("\n").find((line) => line.includes("og:description"));
    expect(descLine).toContain('">');
  });

  it("truncates an overly long description with an ellipsis", async () => {
    await publishChapterOgSnapshot(baseChapter({ description: "x".repeat(400) }));
    const html = putBody();
    const match = html.match(/property="og:description" content="([^"]*)"/);
    expect(match?.[1]).toHaveLength(200);
    expect(match?.[1]?.endsWith("…")).toBe(true);
  });

  it("falls back to a default description when the chapter has none", async () => {
    await publishChapterOgSnapshot(baseChapter({ description: null }));
    expect(putBody()).toContain(
      "Join our Practical Philosophy group for open discussions and real community.",
    );
  });

  it("prefers logoUrl over groupPhotoUrl for og:image", async () => {
    await publishChapterOgSnapshot(
      baseChapter({
        logoUrl: "https://media.example/logo.jpg",
        groupPhotoUrl: "https://media.example/group.jpg",
      }),
    );
    const html = putBody();
    expect(html).toContain('<meta property="og:image" content="https://media.example/logo.jpg">');
    expect(html).not.toContain("group.jpg");
  });

  it("falls back to groupPhotoUrl when there's no logo", async () => {
    await publishChapterOgSnapshot(
      baseChapter({ logoUrl: null, groupPhotoUrl: "https://media.example/group.jpg" }),
    );
    expect(putBody()).toContain(
      '<meta property="og:image" content="https://media.example/group.jpg">',
    );
  });

  it("omits image tags entirely when the chapter has no photo", async () => {
    await publishChapterOgSnapshot(baseChapter({ logoUrl: null, groupPhotoUrl: null }));
    const html = putBody();
    expect(html).not.toContain("og:image");
    expect(html).not.toContain("twitter:image");
    expect(html).toContain('<meta name="twitter:card" content="summary">');
  });

  it("escapes HTML-significant characters in name/description", async () => {
    await publishChapterOgSnapshot(
      baseChapter({ name: 'Toronto "Downtown" <Group>', description: "A & B discussion" }),
    );
    const html = putBody();
    expect(html).toContain("&quot;Downtown&quot;");
    expect(html).toContain("&lt;Group&gt;");
    expect(html).toContain("A &amp; B discussion");
  });

  it("replaces the template's <title> instead of leaving a duplicate", async () => {
    await publishChapterOgSnapshot(baseChapter({ name: "Toronto" }));
    const html = putBody();
    expect(html.match(/<title>/g)).toHaveLength(1);
    expect(html).not.toContain("<title>Practical Philosophy</title>");
  });

  it("does nothing when WEB_BUCKET_NAME/WEB_URL aren't configured", async () => {
    const original = { bucket: process.env.WEB_BUCKET_NAME, url: process.env.WEB_URL };
    delete process.env.WEB_BUCKET_NAME;
    delete process.env.WEB_URL;
    vi.resetModules();
    const { publishChapterOgSnapshot: publishWithoutEnv } = await import("./og-snapshot.js");
    await publishWithoutEnv(baseChapter());
    expect(s3Mock.commandCalls(PutObjectCommand)).toHaveLength(0);
    process.env.WEB_BUCKET_NAME = original.bucket;
    process.env.WEB_URL = original.url;
  });

  it("swallows S3 errors instead of throwing", async () => {
    s3Mock.on(GetObjectCommand).rejects(new Error("S3 is down"));
    await expect(publishChapterOgSnapshot(baseChapter())).resolves.toBeUndefined();
  });
});

describe("withoutSitePreviewTags", () => {
  it("drops the app's own preview tags, even when Prettier split them across lines", () => {
    const template = `<head>
    <title>Practical Philosophy</title>
    <meta
      name="description"
      content="Site description"
    />
    <meta property="og:title" content="Practical Philosophy" />
    <meta property="og:image" content="https://app/og-image.png" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta charset="UTF-8" />
  </head>`;
    const out = withoutSitePreviewTags(template);
    expect(out).not.toMatch(/og:|twitter:|name="description"/);
    expect(out).toContain('<meta charset="UTF-8" />');
    expect(out).toContain("<title>Practical Philosophy</title>");
  });
});

describe("withLiveAppBundle", () => {
  it("drops the build's hashed script/stylesheet tags and loads the live ones instead", () => {
    const html = withLiveAppBundle(`<!doctype html>
<html lang="en">
  <head>
    <link rel="icon" type="image/png" href="/logo-mark.png" />
    <script src="/config.js"></script>
    <script type="module" crossorigin src="/assets/index-BsWZd7Nd.js"></script>
    <link rel="stylesheet" crossorigin href="/assets/index-CW4cRcq_.css">
  </head>
  <body><div id="root"></div></body>
</html>`);

    expect(html).not.toContain("index-BsWZd7Nd.js");
    expect(html).not.toContain("index-CW4cRcq_.css");
    expect(html).toContain('<script src="/config.js"></script>');
    expect(html).toContain('<link rel="icon" type="image/png" href="/logo-mark.png" />');
    // The loader is a file (CSP: scripts from this origin only), never inline.
    expect(html).toContain('<script type="module" src="/live-bundle.js"></script>');
    expect(html).not.toMatch(/<script type="module">/);
    expect(html.indexOf("/live-bundle.js")).toBeLessThan(html.indexOf("</head>"));
  });
});
