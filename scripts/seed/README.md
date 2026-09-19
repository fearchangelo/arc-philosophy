# Seed scripts

One-off data-population scripts, not part of the deployed app. Run with
`npx tsx` against a real deployed stack's resources - they call the same
repo functions (`api/src/**/repo.ts`) the Lambda handlers use, so the data
they write is guaranteed to match the app's actual schema.

Get the env var values from `cdk deploy`'s outputs (or
`aws cloudformation describe-stacks --stack-name PhilosophyStack`).

## 1. Seed chapters (with group photos)

Downloads each chapter's photo from its source URL and re-uploads it to
the media bucket, then creates the chapter via `chapters/repo.ts`'s
`createChapter`. Writes `chapter-name-to-id.json` (gitignored - it's
specific to one deployment) mapping every chapter's display name *and*
CSV column alias to its real id, for `seed-meetings.ts` to consume.

```
TABLE_NAME=<TableName> MEDIA_BUCKET=<bucket physical name> MEDIA_DOMAIN=<MediaDomain> \
  npx tsx scripts/seed/seed-chapters.ts
```

Source data: `chapters-data.json` (name/city/country/lat/lng/timezone/
language/photo URL/CSV column aliases). Idempotent - re-running skips
chapters that already exist by name.

## 2. Seed historical meetings + attendance + topic

Backfills one manual Meeting per (chapter, date) from a weekly attendance
spreadsheet export (columns: Topic, Date, then one attendance column per
chapter, ending at a "Total" column). Requires `chapter-name-to-id.json`
from step 1.

```
TABLE_NAME=<TableName> npx tsx scripts/seed/seed-meetings.ts "/path/to/attendance.csv"
```

Time/address aren't in the spreadsheet, so every seeded meeting gets an
explicit placeholder address rather than a guess - see
`seed-meetings.ts`'s `PLACEHOLDER_ADDRESS`. Idempotent - re-running a
(chapter, date) that already has a meeting just updates its attendance
count instead of erroring.

## 3. Seed the topic catalog

```
TABLE_NAME=<TableName> npx tsx scripts/seed/seed-topic-catalog.ts
```

Source data: `topics-data.json` (name + description). Re-running
overwrites each entry (upsert by slug), so editing a description just
means editing the JSON and re-running.
