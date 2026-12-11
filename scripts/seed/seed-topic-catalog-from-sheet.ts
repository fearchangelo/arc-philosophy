// One-off seed: the org's Topic Catalog Google Sheet, with each topic's
// poster image (linked from the Poster column) rehosted onto our own media
// bucket/CloudFront domain instead of hotlinking Google Drive. The sheet's
// Drive links stay out of the repo: they come from topic-images.local.json
// (gitignored; topic name -> Drive share URL) when it exists, and topics
// are seeded without images otherwise. A topic's Spanish/French jump-off questions (when the sheet has
// them) land on jumpOffQuestionsEs/Fr of that same entry - one topic with
// an EN/ES/FR toggle in the UI, not a separate catalog entry per language.
//   TABLE_NAME=... MEDIA_BUCKET=... MEDIA_DOMAIN=... AWS_REGION=ca-central-1 \
//     npx tsx scripts/seed/seed-topic-catalog-from-sheet.ts
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { createTopic } from "../../api/src/topic-catalog/repo.js";

interface RawEntry {
  name: string;
  jumpOffQuestions: string;
  jumpOffQuestionsEs: string;
  jumpOffQuestionsFr: string;
}

const MEDIA_BUCKET = process.env.MEDIA_BUCKET ?? "";
const MEDIA_DOMAIN = process.env.MEDIA_DOMAIN ?? "";
if (!MEDIA_BUCKET || !MEDIA_DOMAIN) throw new Error("MEDIA_BUCKET and MEDIA_DOMAIN are required");

const s3 = new S3Client({});
// Keyed by the sheet's Drive URL, not the file id, since that's what a
// caller has on hand - a handful of topics reuse the same poster image
// across more than one row.
const imageCache = new Map<string, string | null>();

function driveFileId(url: string): string | null {
  // Covers both share-link shapes the sheet uses: .../file/d/<id>/view and
  // .../open?id=<id>.
  const m = url.match(/\/d\/([a-zA-Z0-9_-]+)/) ?? url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

// Google Drive serves whatever the file actually is - a handful of rows
// in the sheet link a .psd instead of a flattened image - so this checks
// magic bytes rather than trusting the Drive filename/content-type.
function sniffImageType(buf: Buffer): { ext: string; contentType: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: "jpg", contentType: "image/jpeg" };
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { ext: "png", contentType: "image/png" };
  }
  return null;
}

async function downloadAndRehost(driveUrl: string): Promise<string | null> {
  if (imageCache.has(driveUrl)) return imageCache.get(driveUrl) ?? null;
  const id = driveFileId(driveUrl);
  if (!id) {
    console.warn(`  ! could not extract a Drive file id from ${driveUrl}`);
    imageCache.set(driveUrl, null);
    return null;
  }
  try {
    const res = await fetch(`https://drive.google.com/uc?export=download&id=${id}`, {
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const sniffed = sniffImageType(buf);
    if (!sniffed) {
      console.warn(
        `  ! ${driveUrl} isn't a JPEG/PNG (likely a .psd) - leaving this topic imageless`,
      );
      imageCache.set(driveUrl, null);
      return null;
    }
    const key = `topics/catalog/${randomUUID()}.${sniffed.ext}`;
    await s3.send(
      new PutObjectCommand({
        Bucket: MEDIA_BUCKET,
        Key: key,
        Body: buf,
        ContentType: sniffed.contentType,
      }),
    );
    const photoUrl = `https://${MEDIA_DOMAIN}/${key}`;
    imageCache.set(driveUrl, photoUrl);
    return photoUrl;
  } catch (err) {
    console.warn(`  ! failed to download/rehost ${driveUrl}: ${(err as Error).message}`);
    imageCache.set(driveUrl, null);
    return null;
  }
}

async function readDriveImageUrls(): Promise<Record<string, string>> {
  try {
    const raw = await readFile(new URL("./topic-images.local.json", import.meta.url), "utf-8");
    return JSON.parse(raw) as Record<string, string>;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    console.warn("No topic-images.local.json: seeding topics without poster images.");
    return {};
  }
}

async function main() {
  const raw = await readFile(new URL("./topics-from-sheet.json", import.meta.url), "utf-8");
  const entries = JSON.parse(raw) as RawEntry[];
  const driveImageUrls = await readDriveImageUrls();

  let created = 0;
  let withImage = 0;
  let variantsCreated = 0;
  let failed = 0;

  for (const [i, entry] of entries.entries()) {
    process.stdout.write(`[${i + 1}/${entries.length}] ${entry.name} ... `);
    try {
      const driveUrl = driveImageUrls[entry.name];
      const imageUrl = driveUrl ? await downloadAndRehost(driveUrl) : null;
      if (imageUrl) withImage++;

      // Spanish/French jump-off questions live on this same entry (its
      // own EN/ES/FR toggle in the UI), not as separate catalog entries.
      await createTopic(
        entry.name,
        imageUrl,
        entry.jumpOffQuestions || null,
        entry.jumpOffQuestionsEs || null,
        entry.jumpOffQuestionsFr || null,
      );
      created++;
      if (entry.jumpOffQuestionsEs) variantsCreated++;
      if (entry.jumpOffQuestionsFr) variantsCreated++;
      console.log(`ok${imageUrl ? "" : " (no image)"}`);
    } catch (err) {
      failed++;
      console.log(`FAILED: ${(err as Error).message}`);
    }
  }

  console.log(
    `\nDone. ${created} topics created (${withImage} with an image), ${variantsCreated} language-variant entries, ${failed} failed.`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
