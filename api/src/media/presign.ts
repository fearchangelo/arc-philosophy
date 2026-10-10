import { randomUUID } from "node:crypto";
import {
  DeleteObjectsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const s3 = new S3Client({});
const MEDIA_BUCKET = process.env.MEDIA_BUCKET ?? "";
const MEDIA_DOMAIN = process.env.MEDIA_DOMAIN ?? "";

const UPLOAD_URL_TTL_SECONDS = 300;

// Direct-to-S3 presigned upload, not routed through Lambda/API Gateway -
// see docs/PLAN.md's Stack section for why (payload-size limits). Reads go
// through CloudFront (MEDIA_DOMAIN) rather than S3 directly, since this
// product's audience is genuinely global (30 countries).
export async function createUploadUrl(
  keyPrefix: string,
  contentType: string,
): Promise<{ uploadUrl: string; photoUrl: string }> {
  const extension = contentType === "image/png" ? "png" : "jpg";
  const key = `${keyPrefix}/${randomUUID()}.${extension}`;

  const uploadUrl = await getSignedUrl(
    s3,
    new PutObjectCommand({ Bucket: MEDIA_BUCKET, Key: key, ContentType: contentType }),
    { expiresIn: UPLOAD_URL_TTL_SECONDS },
  );

  return { uploadUrl, photoUrl: `https://${MEDIA_DOMAIN}/${key}` };
}

// Account deletion (privacy/personal-data.ts) - every profile picture this
// person ever uploaded (GET /me/profile/photo-upload-url writes them under
// profiles/<sub>/), not just the current one.
export async function deleteProfilePhotos(sub: string): Promise<void> {
  let token: string | undefined;
  do {
    const page = await s3.send(
      new ListObjectsV2Command({
        Bucket: MEDIA_BUCKET,
        Prefix: `profiles/${sub}/`,
        ContinuationToken: token,
      }),
    );
    const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
    if (keys.length > 0) {
      await s3.send(new DeleteObjectsCommand({ Bucket: MEDIA_BUCKET, Delete: { Objects: keys } }));
    }
    token = page.NextContinuationToken;
  } while (token);
}
