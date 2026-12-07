/* global window, document, localStorage, getComputedStyle -- used inside page.evaluate() callbacks, which run in the browser */
// A device-lab pass over the online-sessions screens: the same mocked
// backend as capture.mjs, but every page on a matrix of phone and tablet
// viewports (iPhone SE through 15 Plus, small/large Android, a folded
// Fold, tablets, landscape, keyboard open), with the notch / home
// indicator / Android gesture bar emulated the way Capacitor reports
// them (--safe-area-inset-*). Each page gets a screenshot and a set of
// automated layout checks; anything off is listed at the end and in
// report.json. See README.md.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import chromium from "@sparticuz/chromium";
import puppeteer from "puppeteer-core";

const HERE = path.dirname(fileURLToPath(import.meta.url));
function pickOut() {
  const wanted = path.join(process.env.OUT ?? "/screenshot", "devices");
  try {
    fs.mkdirSync(wanted, { recursive: true });
    return wanted;
  } catch {
    const fallback = path.resolve(HERE, "../../screenshot/devices");
    console.warn(`Cannot write to ${wanted}; writing to ${fallback} instead`);
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}
const OUT = pickOut();
const BASE = "http://localhost:5173";
const LIVE = "01JLIVE0000000000000000001";
const SCHEDULED = "01JLIVE0000000000000000002";
const ENDED = "01JLIVE0000000000000000003";

// CSS px. `insets` are what the platform reports for the status bar /
// notch (top), home indicator or gesture bar (bottom), and landscape
// notch (left/right). `keyboard` shrinks the viewport the way Android
// Chrome (and Capacitor's WebView) does when the keyboard opens.
const DEVICES = [
  { name: "iphone-se", width: 375, height: 667, dsf: 2 },
  { name: "iphone-14", width: 390, height: 844, dsf: 3, insets: { top: 47, bottom: 34 } },
  { name: "iphone-15-pro", width: 393, height: 852, dsf: 3, insets: { top: 59, bottom: 34 } },
  { name: "iphone-15-plus", width: 430, height: 932, dsf: 3, insets: { top: 59, bottom: 34 } },
  { name: "android-small", width: 360, height: 640, dsf: 2, insets: { top: 24, bottom: 48 } },
  { name: "galaxy-a", width: 360, height: 800, dsf: 3, insets: { top: 24, bottom: 48 } },
  { name: "pixel-7", width: 412, height: 915, dsf: 2.6, insets: { top: 24, bottom: 24 } },
  { name: "galaxy-fold-closed", width: 280, height: 653, dsf: 3, insets: { top: 24, bottom: 24 } },
  { name: "ipad-mini", width: 744, height: 1133, dsf: 2 },
  { name: "android-tablet", width: 800, height: 1280, dsf: 2 },
  {
    name: "iphone-14-landscape",
    width: 844,
    height: 390,
    dsf: 3,
    insets: { left: 47, right: 47, bottom: 21 },
  },
  {
    name: "pixel-7-keyboard",
    width: 412,
    height: 915,
    dsf: 2.6,
    insets: { top: 24, bottom: 24 },
    keyboard: 340,
  },
];

const PAGES = [
  { name: "home", path: "/", as: "member" },
  { name: "group", path: "/chapters/c1", as: "member" },
  { name: "room", path: `/live/${LIVE}`, as: "member", settle: 3500, room: true },
  { name: "room-moderator", path: `/live/${LIVE}`, as: "admin", settle: 3500, room: true },
  { name: "scheduled", path: `/live/${SCHEDULED}`, as: "member" },
  { name: "ended", path: `/live/${ENDED}`, as: "member" },
  { name: "hub", path: "/live", as: "member" },
  { name: "notifications", path: "/notifications", as: "member" },
  { name: "admin-list", path: "/admin/live-sessions", as: "admin" },
  { name: "admin-form", path: "/admin/live-sessions/new", as: "admin" },
];

function fakeJwt(claims) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${b64({ alg: "none" })}.${b64({ exp: Math.floor(Date.now() / 1000) + 86400, ...claims })}.sig`;
}
const TOKENS = {
  member: fakeJwt({ sub: "me", email: "jordan@example.com" }),
  admin: fakeJwt({ sub: "me", email: "jordan@example.com", "cognito:groups": ["Admins"] }),
};

const browser = await puppeteer.launch({
  args: [...chromium.args, "--no-sandbox", "--font-render-hinting=none"],
  executablePath: await chromium.executablePath(),
  headless: true,
});

// What the page reports about itself once settled. Runs in the browser.
function inspect() {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const issues = [];
  const hOverflow = document.documentElement.scrollWidth - vw;
  if (hOverflow > 1) issues.push(`page scrolls horizontally by ${hOverflow}px`);

  // Anything that pokes out past the right or left edge and isn't inside
  // a deliberate horizontal scroller.
  const inScroller = (el) => {
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o === "auto" || o === "scroll" || o === "hidden") return true;
    }
    return false;
  };
  const label = (el) =>
    `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.trim().split(/\s+/).slice(0, 2).join(".") : ""}`;
  const spills = [];
  for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if ((r.right > vw + 1 || r.left < -1) && !inScroller(el)) spills.push(label(el));
  }
  if (spills.length)
    issues.push(`spills past the viewport edge: ${[...new Set(spills)].slice(0, 6).join(", ")}`);

  // Text cut off inside its own box (single-line overflow with a visible
  // ellipsis is fine; clipped without one isn't).
  const clipped = [];
  for (const el of document.querySelectorAll("h1,h2,h3,strong,span,a,button,td,th,p,label")) {
    const cs = getComputedStyle(el);
    if (
      cs.overflow === "hidden" &&
      cs.textOverflow !== "ellipsis" &&
      el.scrollWidth > el.clientWidth + 2
    ) {
      clipped.push(label(el));
    }
  }
  if (clipped.length) issues.push(`text clipped: ${[...new Set(clipped)].slice(0, 5).join(", ")}`);

  // Tap targets below 32px in either dimension among the interactive
  // controls this feature added.
  const small = [];
  for (const el of document.querySelectorAll(
    ".live-reaction, .live-reaction-menu button, .pill, .chat-form .btn, .md-tile, .bottomnav a, .text-btn",
  )) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && (r.height < 24 || r.width < 24))
      small.push(`${label(el)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  if (small.length) issues.push(`tiny tap targets: ${[...new Set(small)].slice(0, 5).join(", ")}`);

  // The leaderboard must fit without sideways scrolling - its number
  // column is the point of it.
  const board = document.querySelector(".leaderboard-table")?.closest(".data-table-wrap");
  if (board && board.scrollWidth > board.clientWidth + 1) {
    issues.push(`leaderboard scrolls sideways by ${board.scrollWidth - board.clientWidth}px`);
  }

  const nav = document.querySelector(".bottomnav");
  const navTop = nav ? nav.getBoundingClientRect().top : vh;
  const topnav = document.querySelector(".topnav");
  const result = { hOverflow, issues, navTop: Math.round(navTop), vh, vw };

  // Fixed bars shouldn't cover page content at the top.
  if (topnav) {
    const t = topnav.getBoundingClientRect();
    const main = document.querySelector(".app-main")?.getBoundingClientRect();
    // Only meaningful before any scrolling - once scrolled, content
    // passing under a sticky bar is the point of a sticky bar.
    if (
      window.scrollY < 2 &&
      main &&
      main.top < t.bottom - 1 &&
      getComputedStyle(topnav).position !== "static"
    ) {
      issues.push(`top bar covers ${Math.round(t.bottom - main.top)}px of content`);
    }
  }
  const log = document.querySelector(".live-log");
  const form = document.querySelector(".chat-form");
  if (log && form) {
    const lr = log.getBoundingClientRect();
    const fr = form.getBoundingClientRect();
    result.logHeight = Math.round(lr.height);
    result.composerBottom = Math.round(fr.bottom);
    result.composerVisible = fr.bottom <= navTop + 1;
    if (lr.height < 180) issues.push(`chat log only ${Math.round(lr.height)}px tall`);
  }
  return result;
}

// After scrolling to the very bottom, nothing should sit under the tab bar.
function inspectBottom() {
  window.scrollTo(0, document.documentElement.scrollHeight);
  const nav = document.querySelector(".bottomnav");
  if (!nav) return { ok: true };
  const navTop = nav.getBoundingClientRect().top;
  const last = [...document.querySelectorAll(".app-main .page > *")].at(-1);
  if (!last) return { ok: true };
  const r = last.getBoundingClientRect();
  return { ok: r.bottom <= navTop + 1, overlap: Math.round(r.bottom - navTop) };
}

const report = [];
for (const device of DEVICES) {
  const dir = path.join(OUT, device.name);
  fs.mkdirSync(dir, { recursive: true });
  for (const pg of PAGES) {
    const page = await browser.newPage();
    const height = device.keyboard ? device.height - device.keyboard : device.height;
    await page.setViewport({
      width: device.width,
      height,
      deviceScaleFactor: device.dsf,
      isMobile: device.width < 700,
      hasTouch: true,
    });
    const insets = device.insets ?? {};
    await page.evaluateOnNewDocument(
      (t, ins) => {
        localStorage.setItem("philosophy.id_token", t);
        localStorage.setItem("philosophy.access_token", t);
        localStorage.setItem("philosophy.refresh_token", "r");
        localStorage.setItem("introSeen", "1");
        // What Capacitor injects on Android (and what the CSS reads on
        // every platform via --inset-top/--inset-bottom).
        const style = document.createElement("style");
        style.textContent = `:root{--safe-area-inset-top:${ins.top ?? 0}px;--safe-area-inset-bottom:${ins.bottom ?? 0}px;--safe-area-inset-left:${ins.left ?? 0}px;--safe-area-inset-right:${ins.right ?? 0}px}`;
        document.addEventListener("DOMContentLoaded", () => document.head.appendChild(style));
      },
      TOKENS[pg.as],
      insets,
    );
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(`${BASE}${pg.path}`, { waitUntil: "networkidle0" });
    await page
      .waitForFunction(() => !document.querySelector(".page-pending"), { timeout: 15000 })
      .catch(() => {});
    await new Promise((r) => setTimeout(r, pg.settle ?? 700));
    if (pg.room && device.keyboard) {
      // Keyboard open = the composer is focused.
      await page.focus(".chat-form input").catch(() => {});
      await new Promise((r) => setTimeout(r, 300));
    }
    const result = await page.evaluate(inspect);
    await page.screenshot({ path: path.join(dir, `${pg.name}.png`) });
    const bottom = await page.evaluate(inspectBottom);
    if (!bottom.ok) result.issues.push(`content hidden under the tab bar by ${bottom.overlap}px`);
    if (errors.length) result.issues.push(`page errors: ${errors.join("; ")}`);
    report.push({ device: device.name, page: pg.name, ...result });
    const flag = result.issues.length ? "!!" : "ok";
    const room = result.logHeight
      ? ` log=${result.logHeight}px composer=${result.composerVisible ? "visible" : "below fold"}`
      : "";
    console.log(
      `${flag} ${device.name.padEnd(20)} ${pg.name.padEnd(16)}${room}${result.issues.length ? "  " + result.issues.join(" | ") : ""}`,
    );
    await page.close();
  }
}
await browser.close();
fs.writeFileSync(path.join(OUT, "report.json"), JSON.stringify(report, null, 2));
const bad = report.filter((r) => r.issues.length);
console.log(`\n${report.length} page renders, ${bad.length} with issues`);
