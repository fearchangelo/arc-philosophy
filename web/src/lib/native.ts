import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { PushNotifications } from "@capacitor/push-notifications";
import { Share } from "@capacitor/share";
import { CapacitorCalendar } from "@ebarooni/capacitor-calendar";
import { api } from "./api";
import { isNativeApp, nativePlatform, NATIVE_CALLBACK_URL, pushAvailable } from "./platform";
import { MEETING_LENGTH_MS } from "./timezone";

// Native features of the iOS/Android app (mobile/). Everything here is a
// no-op in a browser except addToCalendar, which falls back to an .ics
// download - the web app stays fully usable on its own.

const PUSH_TOKEN_KEY = "philosophy.push_token";

let listenersStarted = false;

// Once, at app start (App.tsx). `navigate` is React Router's.
export function startNativeListeners(navigate: (path: string) => void): void {
  if (!isNativeApp || listenersStarted) return;
  listenersStarted = true;

  // Google sign-in runs in the system browser (Google refuses embedded web
  // views); Cognito returns to club.practicalphilosophy.app://callback?code=…,
  // which reopens the app here. Hand the code to the normal /callback page.
  void App.addListener("appUrlOpen", ({ url }) => {
    if (url.startsWith(NATIVE_CALLBACK_URL)) {
      void Browser.close().catch(() => {});
      const query = url.slice(NATIVE_CALLBACK_URL.length);
      navigate(`/callback${query.startsWith("?") ? query : ""}`);
      return;
    }
    // A shared https link to this app's site (once universal/app links are
    // set up - see mobile/README.md): open that page in the app.
    try {
      const parsed = new URL(url);
      if (parsed.protocol === "https:") navigate(`${parsed.pathname}${parsed.search}`);
    } catch {
      // Not a URL we understand - ignore.
    }
  });

  if (!pushAvailable()) return;

  void PushNotifications.addListener("registration", ({ value }) => {
    try {
      localStorage.setItem(PUSH_TOKEN_KEY, value);
    } catch {
      // Not persisted - sign-out just won't be able to unregister it.
    }
    void api.registerDevice(nativePlatform === "ios" ? "ios" : "android", value).catch(() => {});
  });

  void PushNotifications.addListener("registrationError", (err) => {
    console.warn("Push registration failed", err);
  });

  // Tapping a notification opens what it's about (the same link the in-app
  // Notifications page uses - api/src/push/send.ts sends it as `link`).
  void PushNotifications.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const link = (notification.data as { link?: string } | undefined)?.link;
    navigate(link && link.startsWith("/") ? link : "/notifications");
  });
}

// After sign-in (App.tsx, once per launch while signed in): ask for
// permission the first time, then register this phone for pushes.
export async function registerPush(): Promise<void> {
  if (!pushAvailable()) return;
  try {
    let permission = await PushNotifications.checkPermissions();
    if (permission.receive === "prompt" || permission.receive === "prompt-with-rationale") {
      permission = await PushNotifications.requestPermissions();
    }
    if (permission.receive !== "granted") return;
    await PushNotifications.register();
  } catch (err) {
    console.warn("Push setup failed", err);
  }
}

// Before signing out: stop this phone getting the signed-out user's
// notifications. Needs the session still valid, so it runs first.
export async function unregisterPush(): Promise<void> {
  if (!isNativeApp) return;
  let token: string | null = null;
  try {
    token = localStorage.getItem(PUSH_TOKEN_KEY);
    localStorage.removeItem(PUSH_TOKEN_KEY);
  } catch {
    token = null;
  }
  if (token) await api.unregisterDevice(token).catch(() => {});
}

// Opens a sign-in URL: the system browser in the app (so Google allows it,
// and it can return via NATIVE_CALLBACK_URL), the same tab on the web.
export async function openSignIn(url: string): Promise<void> {
  if (isNativeApp) await Browser.open({ url });
  else window.location.href = url;
}

// The native share sheet in the app; null in a browser (callers fall back
// to their own Web Share / clipboard handling - lib/share.ts).
export async function nativeShare(title: string, url: string): Promise<"shared" | "failed" | null> {
  if (!isNativeApp) return null;
  try {
    await Share.share({ title, url, dialogTitle: title });
    return "shared";
  } catch {
    return "failed";
  }
}

// "2026-10-08" + "18:30" in "America/Vancouver" -> that instant's epoch ms.
function zonedTimeToEpoch(date: string, time: string, timeZone: string): number {
  const asIfUtc = Date.parse(`${date}T${time}:00Z`);
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-US", {
        timeZone,
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
        .formatToParts(new Date(asIfUtc))
        .map((p) => [p.type, p.value]),
    );
    const zonedAsUtc = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    return asIfUtc - (zonedAsUtc - asIfUtc);
  } catch {
    return asIfUtc;
  }
}

export interface CalendarMeeting {
  title: string;
  date: string;
  time: string;
  timeZone: string;
  location: string;
  url: string;
  description?: string;
}

function icsEscape(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/[,;]/g, (c) => `\\${c}`);
}

function icsDate(epoch: number): string {
  return new Date(epoch)
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

// "Add to calendar": the phone's own new-event screen, pre-filled, in the
// app; an .ics file in a browser (opens in Calendar/Outlook/Google).
export async function addToCalendar(meeting: CalendarMeeting): Promise<void> {
  const start = zonedTimeToEpoch(meeting.date, meeting.time, meeting.timeZone);
  const end = start + MEETING_LENGTH_MS;
  if (isNativeApp) {
    await CapacitorCalendar.createEventWithPrompt({
      title: meeting.title,
      location: meeting.location,
      startDate: start,
      endDate: end,
      url: meeting.url,
      description: meeting.description ?? meeting.url,
      alerts: [-60],
    });
    return;
  }
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Practical Philosophy//Meetings//EN",
    "BEGIN:VEVENT",
    `UID:${meeting.date}-${encodeURIComponent(meeting.url)}@practicalphilosophy`,
    `DTSTAMP:${icsDate(Date.now())}`,
    `DTSTART:${icsDate(start)}`,
    `DTEND:${icsDate(end)}`,
    `SUMMARY:${icsEscape(meeting.title)}`,
    `LOCATION:${icsEscape(meeting.location)}`,
    `DESCRIPTION:${icsEscape(meeting.description ?? meeting.url)}`,
    `URL:${meeting.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const link = document.createElement("a");
  link.href = href;
  link.download = `${meeting.title.replace(/[^\w -]+/g, "").trim() || "meeting"}.ics`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
