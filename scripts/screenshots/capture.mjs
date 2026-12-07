/* global window, document, localStorage -- used inside page.evaluate() callbacks, which run in the browser */
import fs from "node:fs";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";

// Drives a headless Chromium through the online-sessions screens against
// mock-backend.mjs and writes PNGs to OUT (default /screenshot, falling
// back to ../../screenshot when the root isn't writable) - see README.md.
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
function pickOut() {
  const wanted = process.env.OUT ?? "/screenshot";
  try {
    fs.mkdirSync(wanted, { recursive: true });
    return wanted;
  } catch {
    const fallback = path.resolve(HERE, "../../screenshot");
    console.warn(`Cannot write to ${wanted}; writing to ${fallback} instead`);
    return fallback;
  }
}
const OUT = pickOut();
const BASE = "http://localhost:5173";
fs.mkdirSync(OUT, { recursive: true });

const LIVE = "01JLIVE0000000000000000001";
const SCHEDULED = "01JLIVE0000000000000000002";
const ENDED = "01JLIVE0000000000000000003";

function fakeJwt(claims) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400, ...claims })}.sig`;
}
const memberToken = fakeJwt({ sub: "me", email: "jordan@example.com" });
const adminToken = fakeJwt({
  sub: "me",
  email: "jordan@example.com",
  "cognito:groups": ["Admins"],
});

const browser = await puppeteer.launch({
  args: [...chromium.args, "--no-sandbox", "--font-render-hinting=none"],
  executablePath: await chromium.executablePath(),
  headless: true,
});

const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };

async function newPage(token, viewport) {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  await page.evaluateOnNewDocument((t) => {
    localStorage.setItem("philosophy.id_token", t);
    localStorage.setItem("philosophy.access_token", t);
    localStorage.setItem("philosophy.refresh_token", "r");
    localStorage.setItem("introSeen", "1");
  }, token);
  page.on("pageerror", (e) => console.log("pageerror", e.message));
  return page;
}

// Waits for the page-ready gate (lib/pageReady.tsx) to reveal the page,
// then a beat for fonts/images and the socket.
async function settle(page, extraMs = 800) {
  await page
    .waitForFunction(() => !document.querySelector(".page-pending"), { timeout: 15000 })
    .catch(() => {});
  await new Promise((r) => setTimeout(r, extraMs));
}

// A full-page capture would paint the fixed bottom tab bar mid-page (at
// the bottom of the original viewport); pin it to the document's end for
// the capture instead.
async function shot(page, name, opts = {}) {
  const fullPage = opts.fullPage ?? true;
  if (fullPage) {
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      const style = document.createElement("style");
      style.id = "__shot";
      style.textContent = ".app-shell{position:relative}.bottomnav{position:absolute}";
      document.head.appendChild(style);
    });
  }
  await page.screenshot({ path: `${OUT}/${name}.png`, fullPage });
  if (fullPage) await page.evaluate(() => document.getElementById("__shot")?.remove());
  console.log("saved", name);
}

async function go(page, path, extraMs) {
  await page.goto(`${BASE}${path}`, { waitUntil: "networkidle0" });
  await settle(page, extraMs);
}

// --- Member, desktop -------------------------------------------------------
{
  const page = await newPage(memberToken, DESKTOP);

  await go(page, "/");
  await shot(page, "01-home-with-online-sessions-panel");

  await go(page, "/chapters/c1");
  await shot(page, "02-group-page-with-online-sessions-panel");

  await go(page, `/live/${SCHEDULED}`);
  await shot(page, "03-live-session-scheduled");

  await go(page, `/live/${LIVE}`, 3500);
  await shot(page, "04-live-session-live-room", { fullPage: false });

  // Reaction picker open on the last message.
  const adders = await page.$$(".live-reaction.add");
  await adders[adders.length - 1].click();
  await new Promise((r) => setTimeout(r, 300));
  await shot(page, "05-live-session-reaction-picker", { fullPage: false });
  await page.mouse.click(5, 300);

  // Send a message.
  await page.type(
    ".chat-form input",
    "Agreed - fortune gives the material, living well is the craft.",
  );
  await page.click(".chat-form .btn");
  await new Promise((r) => setTimeout(r, 1200));
  await shot(page, "06-live-session-after-sending", { fullPage: false });

  await go(page, `/live/${ENDED}`);
  await shot(page, "07-live-session-ended-summary");
  // Vote the recap up, then open the transcript.
  const [voteUp] = await page.$$(".live-recap-vote .live-reaction");
  await voteUp.click();
  await new Promise((r) => setTimeout(r, 500));
  await shot(page, "07b-live-session-recap-voted", { fullPage: false });
  await page.click("button.text-btn[aria-expanded]");
  await new Promise((r) => setTimeout(r, 400));
  await shot(page, "08-live-session-ended-transcript");

  await go(page, "/live");
  await shot(page, "15-online-sessions-hub-leaderboard");
  const pills = await page.$$(".pill-row .pill");
  await pills[3].click();
  await new Promise((r) => setTimeout(r, 300));
  await shot(page, "16-leaderboard-best-recaps-ever");

  await go(page, "/notifications");
  await shot(page, "09-notifications-with-live-session-entries");
  await page.close();
}

// --- Admin, desktop --------------------------------------------------------
{
  const page = await newPage(adminToken, DESKTOP);

  await go(page, "/");
  await page.click(".topnav-avatar-btn");
  await new Promise((r) => setTimeout(r, 300));
  await shot(page, "10-admin-menu-online-sessions-link", { fullPage: false });

  await go(page, "/admin/live-sessions");
  await shot(page, "11-admin-online-sessions-list");

  await go(page, "/admin/live-sessions/new");
  await page.type('input[required][maxlength="120"]', "What does it mean to live well?");
  await page.type("textarea", "A cross-group conversation on this week's topic.");
  // datetime-local: type digits straight into the control.
  const [start, end] = await page.$$('input[type="datetime-local"]');
  await start.focus();
  await page.keyboard.type("11072026");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0700PM");
  await end.focus();
  await page.keyboard.type("11072026");
  await page.keyboard.press("Tab");
  await page.keyboard.type("0830PM");
  const radios = await page.$$('.choice-card input[type="radio"]');
  await radios[1].click();
  await page.waitForSelector('.checkbox-label input[type="checkbox"]');
  const boxes = await page.$$('.checkbox-label input[type="checkbox"]');
  for (const i of [0, 1, 2]) await boxes[i].click();
  await new Promise((r) => setTimeout(r, 300));
  await shot(page, "12-admin-schedule-session-form");

  await go(page, `/admin/live-sessions/${SCHEDULED}/edit`);
  await shot(page, "13-admin-edit-session-form");

  await go(page, `/live/${LIVE}`, 3500);
  await shot(page, "14-live-session-moderator-view", { fullPage: false });
  await page.close();
}

// --- Mobile ----------------------------------------------------------------
{
  const page = await newPage(memberToken, MOBILE);
  await go(page, "/");
  await shot(page, "20-mobile-home-with-online-sessions-panel");
  await go(page, `/live/${LIVE}`, 3500);
  await shot(page, "21-mobile-live-session-room", { fullPage: false });
  await go(page, `/live/${ENDED}`);
  await shot(page, "22-mobile-live-session-ended-summary");
  await go(page, `/live/${SCHEDULED}`);
  await shot(page, "23-mobile-live-session-scheduled", { fullPage: false });
  await go(page, "/live");
  await shot(page, "26-mobile-online-sessions-hub-leaderboard");
  await page.close();

  const admin = await newPage(adminToken, MOBILE);
  await go(admin, "/admin/live-sessions");
  await shot(admin, "24-mobile-admin-online-sessions-list");
  await go(admin, "/admin/live-sessions/new");
  await shot(admin, "25-mobile-admin-schedule-session-form");
  await admin.close();
}

await browser.close();
console.log("done");
