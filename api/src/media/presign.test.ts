import { beforeEach, describe, expect, it, vi } from "vitest";
import { PutObjectCommand } from "@aws-sdk/client-s3";

vi.mock("@aws-sdk/s3-request-presigner", () => ({
  getSignedUrl: vi.fn().mockResolvedValue("https://presigned.example/upload"),
}));

import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createUploadUrl } from "./presign.js";

beforeEach(() => {
  vi.mocked(getSignedUrl).mockClear();
});

describe("createUploadUrl", () => {
  it("uses a .jpg extension for image/jpeg", async () => {
    const { photoUrl } = await createUploadUrl("chapters/c1/meetings/2026-02-05", "image/jpeg");
    expect(photoUrl).toMatch(/\/chapters\/c1\/meetings\/2026-02-05\/[0-9a-f-]+\.jpg$/);
  });

  it("uses a .png extension for image/png", async () => {
    const { photoUrl } = await createUploadUrl("chapters/c1/meetings/2026-02-05", "image/png");
    expect(photoUrl).toMatch(/\.png$/);
  });

  it("defaults to .jpg for any other content type", async () => {
    const { photoUrl } = await createUploadUrl("topics/global", "application/octet-stream");
    expect(photoUrl).toMatch(/\.jpg$/);
  });

  it("returns the presigned URL as-is for uploadUrl", async () => {
    const { uploadUrl } = await createUploadUrl("topics/global", "image/jpeg");
    expect(uploadUrl).toBe("https://presigned.example/upload");
  });

  it("signs a PutObjectCommand with the requested content type", async () => {
    await createUploadUrl("topics/global", "image/png");

    const [, command] = vi.mocked(getSignedUrl).mock.calls[0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect((command as PutObjectCommand).input.ContentType).toBe("image/png");
  });
});
