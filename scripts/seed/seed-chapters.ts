// One-off seed script - NOT part of the deployed app. Run with real AWS
// credentials and the deployed table/media-bucket names set as env vars
// (see README note at the bottom of this file), e.g.:
//
//   TABLE_NAME=... MEDIA_BUCKET=... MEDIA_DOMAIN=... npx tsx scripts/seed/seed-chapters.ts
//
// TABLE_NAME must be set before api/src/lib/dynamo.ts is ever imported
// (it reads process.env.TABLE_NAME once, at module load) - passing it as
// a shell env var for the whole process (rather than setting
// process.env.TABLE_NAME in code) guarantees that ordering.
import { readFile } from "node:fs/promises";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { createChapter, listChapters } from "../../api/src/chapters/repo.js";

const MEDIA_BUCKET = process.env.MEDIA_BUCKET;
const MEDIA_DOMAIN = process.env.MEDIA_DOMAIN;
if (!MEDIA_BUCKET || !MEDIA_DOMAIN) {
  throw new Error("Set MEDIA_BUCKET and MEDIA_DOMAIN env vars before running this script");
}

const s3 = new S3Client({});

interface SeedChapter {
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  timezone: string;
  language: string;
  imageUrl: string | null;
  csvNames: string[];
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "") // strip accents (Querétaro -> Queretaro)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function uploadGroupPhoto(slug: string, sourceUrl: string): Promise<string> {
  const response = await fetch(sourceUrl);
  if (!response.ok) throw new Error(`Failed to fetch ${sourceUrl}: ${response.status}`);
  const contentType = response.headers.get("content-type") ?? "image/jpeg";
  const ext = contentType.includes("png") ? "png" : "jpg";
  const bytes = new Uint8Array(await response.arrayBuffer());
  const key = `chapters/${slug}/group-photo.${ext}`;

  await s3.send(
    new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: key, Body: bytes, ContentType: contentType }),
  );
  return `https://${MEDIA_DOMAIN}/${key}`;
}

async function main() {
  const raw = await readFile(new URL("./chapters-data.json", import.meta.url), "utf-8");
  const chapters = JSON.parse(raw) as SeedChapter[];

  const existing = await listChapters();
  const existingNames = new Set(existing.map((c) => c.name));

  // Maps a chapter's own display name (and every CSV column header that
  // refers to it) to the real chapter id createChapter() generates - the
  // meetings seed script needs this to attribute CSV rows correctly.
  const nameToId: Record<string, string> = {};

  for (const chapter of chapters) {
    if (existingNames.has(chapter.name)) {
      const found = existing.find((c) => c.name === chapter.name)!;
      console.log(`Skipping "${chapter.name}" - already exists (${found.id})`);
      for (const csvName of [chapter.name, ...chapter.csvNames]) nameToId[csvName] = found.id;
      continue;
    }

    let groupPhotoUrl: string | null = null;
    if (chapter.imageUrl) {
      try {
        groupPhotoUrl = await uploadGroupPhoto(slugify(chapter.name), chapter.imageUrl);
      } catch (err) {
        console.error(`  photo upload failed for ${chapter.name}:`, err);
      }
    }

    const created = await createChapter({
      name: chapter.name,
      city: chapter.city,
      country: chapter.country,
      language: chapter.language,
      timezone: chapter.timezone,
      logoUrl: null,
      groupPhotoUrl,
      lat: chapter.lat,
      lng: chapter.lng,
    });

    for (const csvName of [chapter.name, ...chapter.csvNames]) nameToId[csvName] = created.id;
    console.log(`Created "${chapter.name}" (${created.id})${groupPhotoUrl ? " with photo" : ""}`);
  }

  await import("node:fs/promises").then(({ writeFile }) =>
    writeFile(
      new URL("./chapter-name-to-id.json", import.meta.url),
      JSON.stringify(nameToId, null, 2),
    ),
  );
  console.log(`\nDone. ${Object.keys(nameToId).length} name mappings written to chapter-name-to-id.json`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
