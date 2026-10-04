import { generateKeyPairSync } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockClient } from "aws-sdk-client-mock";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";

vi.mock("./devices-repo.js");

import { listDevices, removeDevice } from "./devices-repo.js";

const secretsMock = mockClient(SecretsManagerClient);
const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const fcm = {
  projectId: "pp-app",
  clientEmail: "push@pp-app.iam.gserviceaccount.com",
  privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};

// send.ts caches its config/tokens at module level - a fresh copy per test.
async function loadSend() {
  vi.resetModules();
  return import("./send.js");
}

beforeEach(() => {
  vi.mocked(listDevices).mockReset();
  vi.mocked(removeDevice).mockReset();
  secretsMock.reset();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.PUSH_SECRET_ARN;
});

describe("sendPushToUser", () => {
  it("does nothing when no push credentials are configured", async () => {
    const { sendPushToUser } = await loadSend();
    await sendPushToUser("u1", { title: "Hi" });
    expect(listDevices).not.toHaveBeenCalled();
  });

  it("sends to an Android device through FCM with the notification and its link", async () => {
    process.env.PUSH_SECRET_ARN = "arn:push";
    secretsMock.on(GetSecretValueCommand).resolves({ SecretString: JSON.stringify({ fcm }) });
    vi.mocked(listDevices).mockResolvedValue([
      { userId: "u1", platform: "android", token: "fcm-token-1", updatedAt: "x" },
    ]);
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      url.startsWith("https://oauth2.googleapis.com")
        ? new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }))
        : new Response("{}"),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { sendPushToUser } = await loadSend();
    await sendPushToUser("u1", {
      title: "Vancouver's meeting moved",
      body: "Oct 9 at 6:30 PM",
      link: "/chapters/c1/meetings/2026-10-09",
    });

    const sendCall = fetchMock.mock.calls.find(([url]) => url.includes("fcm.googleapis.com"));
    expect(sendCall?.[0]).toBe("https://fcm.googleapis.com/v1/projects/pp-app/messages:send");
    const init = sendCall?.[1] as unknown as RequestInit;
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer at");
    expect(JSON.parse(String(init.body))).toEqual({
      message: {
        token: "fcm-token-1",
        notification: { title: "Vancouver's meeting moved", body: "Oct 9 at 6:30 PM" },
        data: { link: "/chapters/c1/meetings/2026-10-09" },
        android: { priority: "high" },
      },
    });
    expect(removeDevice).not.toHaveBeenCalled();
  });

  it("forgets a device FCM reports as unregistered", async () => {
    process.env.PUSH_SECRET_ARN = "arn:push";
    secretsMock.on(GetSecretValueCommand).resolves({ SecretString: JSON.stringify({ fcm }) });
    vi.mocked(listDevices).mockResolvedValue([
      { userId: "u1", platform: "android", token: "dead", updatedAt: "x" },
    ]);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("https://oauth2.googleapis.com")
          ? new Response(JSON.stringify({ access_token: "at", expires_in: 3600 }))
          : new Response(
              JSON.stringify({ error: { status: "NOT_FOUND", details: "UNREGISTERED" } }),
              {
                status: 404,
              },
            ),
      ),
    );

    const { sendPushToUser } = await loadSend();
    await sendPushToUser("u1", { title: "Hi" });

    expect(removeDevice).toHaveBeenCalledWith("u1", "dead");
  });

  it("never throws, even when the credentials can't be read", async () => {
    process.env.PUSH_SECRET_ARN = "arn:push";
    secretsMock.on(GetSecretValueCommand).rejects(new Error("AccessDenied"));

    const { sendPushToUser } = await loadSend();
    await expect(sendPushToUser("u1", { title: "Hi" })).resolves.toBeUndefined();
    expect(listDevices).not.toHaveBeenCalled();
  });
});
