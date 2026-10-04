import { connect } from "node:http2";
import { sign } from "node:crypto";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { listDevices, removeDevice, type Device } from "./devices-repo.js";

// Native push notifications for the mobile apps (mobile/) - every in-app
// notification (notifications/repo.ts's createNotification) is also pushed
// to the recipient's registered phones (devices-repo.ts): Apple Push
// Notification service directly for iOS, Firebase Cloud Messaging (HTTP v1)
// for Android. Talks to both with Node's own http2/crypto - no SDKs.
//
// Credentials live in the PUSH_SECRET_ARN secret (infra/lib/constructs/
// secrets.ts), filled in by hand once the Apple key and Firebase project
// exist (mobile/README.md):
//   { "apns": { "keyId", "teamId", "bundleId", "privateKey" (the .p8 file's
//               PEM text), "production": true|false },
//     "fcm":  { "projectId", "clientEmail", "privateKey" (from the
//               service-account JSON) } }
// Either half may be missing; that platform is then skipped. With no
// secret configured at all (local dev, tests) this is a no-op.
//
// Best-effort throughout: a push failing must never fail the notification
// (or the request) that triggered it.

interface ApnsConfig {
  keyId: string;
  teamId: string;
  bundleId: string;
  privateKey: string;
  production?: boolean;
}

interface FcmConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

interface PushConfig {
  apns?: ApnsConfig;
  fcm?: FcmConfig;
}

export interface PushMessage {
  title: string;
  body?: string | null;
  /** In-app path to open when tapped, e.g. /chapters/<id>/meetings/<date>. */
  link?: string | null;
}

const secrets = new SecretsManagerClient({});
const CONFIG_TTL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 4000;
let cachedConfig: { at: number; value: PushConfig } | null = null;

async function getConfig(): Promise<PushConfig> {
  const arn = process.env.PUSH_SECRET_ARN;
  if (!arn) return {};
  if (cachedConfig && Date.now() - cachedConfig.at < CONFIG_TTL_MS) return cachedConfig.value;
  try {
    const result = await secrets.send(new GetSecretValueCommand({ SecretId: arn }));
    const value = JSON.parse(result.SecretString ?? "{}") as PushConfig;
    cachedConfig = { at: Date.now(), value };
    return value;
  } catch (err) {
    console.error("push: could not read credentials", err);
    return {};
  }
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString("base64url");
}

// A compact JWS - ES256 for APNs, RS256 for Google's OAuth token exchange.
function signJwt(
  header: Record<string, string>,
  claims: Record<string, unknown>,
  privateKey: string,
  alg: "ES256" | "RS256",
): string {
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signature = sign("sha256", Buffer.from(unsigned), {
    key: privateKey,
    ...(alg === "ES256" ? { dsaEncoding: "ieee-p1363" as const } : {}),
  });
  return `${unsigned}.${base64url(signature)}`;
}

// --- APNs (iOS) ------------------------------------------------------------

// Apple accepts a provider token for up to an hour and rejects refreshing
// it more than every 20 minutes - 40 minutes sits safely between.
let apnsToken: { at: number; value: string } | null = null;

function apnsAuthToken(config: ApnsConfig): string {
  if (apnsToken && Date.now() - apnsToken.at < 40 * 60 * 1000) return apnsToken.value;
  const value = signJwt(
    { alg: "ES256", kid: config.keyId },
    { iss: config.teamId, iat: Math.floor(Date.now() / 1000) },
    config.privateKey,
    "ES256",
  );
  apnsToken = { at: Date.now(), value };
  return value;
}

function apnsRequest(
  host: string,
  config: ApnsConfig,
  deviceToken: string,
  payload: string,
): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve) => {
    const client = connect(`https://${host}`);
    const done = (result: { status: number; reason?: string }) => {
      client.close();
      resolve(result);
    };
    client.on("error", () => done({ status: 0, reason: "connection-error" }));
    const req = client.request({
      ":method": "POST",
      ":path": `/3/device/${deviceToken}`,
      authorization: `bearer ${apnsAuthToken(config)}`,
      "apns-topic": config.bundleId,
      "apns-push-type": "alert",
      "apns-priority": "10",
      "content-type": "application/json",
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.close();
      done({ status: 0, reason: "timeout" });
    });
    let status = 0;
    let body = "";
    req.on("response", (headers) => {
      status = Number(headers[":status"]);
    });
    req.on("data", (chunk: Buffer) => {
      body += chunk.toString();
    });
    req.on("end", () => {
      let reason: string | undefined;
      try {
        reason = body ? (JSON.parse(body) as { reason?: string }).reason : undefined;
      } catch {
        reason = undefined;
      }
      done({ status, reason });
    });
    req.on("error", () => done({ status: 0, reason: "request-error" }));
    req.end(payload);
  });
}

// Returns false when the token is dead (uninstalled app, or a token from
// another environment that also failed there) so the caller removes it.
async function sendApns(
  config: ApnsConfig,
  device: Device,
  message: PushMessage,
): Promise<boolean> {
  const payload = JSON.stringify({
    aps: {
      alert: { title: message.title, ...(message.body ? { body: message.body } : {}) },
      sound: "default",
    },
    ...(message.link ? { link: message.link } : {}),
  });
  const primary = config.production === false ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  const fallback =
    primary === "api.push.apple.com" ? "api.sandbox.push.apple.com" : "api.push.apple.com";
  let result = await apnsRequest(primary, config, device.token, payload);
  // A development build (installed from Xcode) only has a sandbox token,
  // and an App Store/TestFlight build only a production one - try the
  // other environment before giving up on a "bad token".
  if (result.status === 400 && result.reason === "BadDeviceToken") {
    result = await apnsRequest(fallback, config, device.token, payload);
  }
  if (result.status === 200) return true;
  if (
    result.status === 410 ||
    result.reason === "BadDeviceToken" ||
    result.reason === "Unregistered"
  ) {
    return false;
  }
  console.error("push: APNs send failed", result.status, result.reason);
  return true;
}

// --- FCM (Android) ---------------------------------------------------------

let fcmAccessToken: { expiresAt: number; value: string } | null = null;

async function fcmAuthToken(config: FcmConfig): Promise<string> {
  if (fcmAccessToken && Date.now() < fcmAccessToken.expiresAt - 60_000) return fcmAccessToken.value;
  const now = Math.floor(Date.now() / 1000);
  const assertion = signJwt(
    { alg: "RS256", typ: "JWT" },
    {
      iss: config.clientEmail,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      iat: now,
      exp: now + 3600,
    },
    config.privateKey,
    "RS256",
  );
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`FCM auth failed: ${response.status}`);
  const data = (await response.json()) as { access_token: string; expires_in: number };
  fcmAccessToken = { value: data.access_token, expiresAt: Date.now() + data.expires_in * 1000 };
  return data.access_token;
}

async function sendFcm(config: FcmConfig, device: Device, message: PushMessage): Promise<boolean> {
  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${config.projectId}/messages:send`,
    {
      method: "POST",
      headers: {
        authorization: `Bearer ${await fcmAuthToken(config)}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: device.token,
          notification: {
            title: message.title,
            ...(message.body ? { body: message.body } : {}),
          },
          ...(message.link ? { data: { link: message.link } } : {}),
          android: { priority: "high" },
        },
      }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    },
  );
  if (response.ok) return true;
  const text = await response.text();
  if (response.status === 404 || text.includes("UNREGISTERED")) return false;
  console.error("push: FCM send failed", response.status, text.slice(0, 300));
  return true;
}

// ---------------------------------------------------------------------------

// Pushes to every phone this user has the app on. Never throws.
export async function sendPushToUser(userId: string, message: PushMessage): Promise<void> {
  try {
    const config = await getConfig();
    if (!config.apns && !config.fcm) return;
    const devices = await listDevices(userId);
    await Promise.all(
      devices.map(async (device) => {
        try {
          const alive =
            device.platform === "ios"
              ? config.apns
                ? await sendApns(config.apns, device, message)
                : true
              : config.fcm
                ? await sendFcm(config.fcm, device, message)
                : true;
          if (!alive) await removeDevice(userId, device.token);
        } catch (err) {
          console.error("push: send failed", device.platform, err);
        }
      }),
    );
  } catch (err) {
    console.error("push: sendPushToUser failed", userId, err);
  }
}
