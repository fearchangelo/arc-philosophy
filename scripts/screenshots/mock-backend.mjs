// A stand-in backend for screenshots (see README.md): static web/dist on
// :5173 (SPA fallback, locally-served fonts, a config.js pointing at the
// mocks), a JSON API on :4000 with just enough of the real response
// shapes for the screens being captured, and a WebSocket on :4001 that
// pushes a couple of live events so the online-session room is seen
// doing its thing. Fixture data only - nothing here talks to AWS.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { WebSocketServer } from "ws";

import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIST = process.env.DIST ?? path.resolve(HERE, "../../web/dist");
const FONTS = path.resolve(HERE, "node_modules/@fontsource");
const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const H = 60 * 60 * 1000;

// --- Fixtures --------------------------------------------------------------

const chapters = [
  { id: "c1", name: "Toronto", city: "Toronto", country: "Canada" },
  { id: "c2", name: "Montréal", city: "Montréal", country: "Canada" },
  { id: "c3", name: "Paris", city: "Paris", country: "France" },
  { id: "c4", name: "São Paulo", city: "São Paulo", country: "Brazil" },
  { id: "c5", name: "Berlin", city: "Berlin", country: "Germany" },
  { id: "c6", name: "Tokyo", city: "Tokyo", country: "Japan" },
].map((c, i) => ({
  ...c,
  stateProvince: null,
  language: "en",
  timezone: "America/Toronto",
  logoUrl: null,
  groupPhotoUrl: null,
  lat: 43.6 + i,
  lng: -79.3 + i,
  mode: "open",
  createdAt: "2025-01-01T00:00:00.000Z",
  memberCount: 120 + i * 37,
  status: "active",
  defaultMeetingAddress: "Toronto Reference Library, 789 Yonge St",
  meetingInstructions: null,
  description:
    "Weekly practical philosophy discussions for anyone open and curious. No background required.",
  donationUrl: null,
}));
const chapterView = (ids) =>
  ids.map((id) => {
    const c = chapters.find((x) => x.id === id);
    return { id, name: c.name, country: c.country };
  });

const sessions = {
  live: {
    id: "01JLIVE0000000000000000001",
    title: "What does it mean to live well?",
    description:
      "A cross-group conversation on this week's topic. Bring one example from your own life.",
    chapterIds: ["c1", "c2", "c3"],
    startAt: iso(now - 22 * 60 * 1000),
    endAt: iso(now + 68 * 60 * 1000),
    createdBy: "admin1",
    createdAt: iso(now - 3 * 24 * H),
    updatedAt: iso(now - 3 * 24 * H),
  },
  scheduled: {
    id: "01JLIVE0000000000000000002",
    title: "Stoicism in a busy week",
    description: null,
    chapterIds: ["c1", "c4", "c5", "c6"],
    startAt: iso(now + 2 * 24 * H + 3 * H),
    endAt: iso(now + 2 * 24 * H + 4.5 * H),
    createdBy: "admin1",
    createdAt: iso(now - 24 * H),
    updatedAt: iso(now - 24 * H),
  },
  ended: {
    id: "01JLIVE0000000000000000003",
    title: "Is courage a habit?",
    description: "Last week's open discussion across the Canadian groups.",
    chapterIds: ["c1", "c2"],
    startAt: iso(now - 6 * 24 * H - 2 * H),
    endAt: iso(now - 6 * 24 * H - 0.5 * H),
    createdBy: "admin1",
    createdAt: iso(now - 10 * 24 * H),
    updatedAt: iso(now - 6 * 24 * H),
    startNotifiedAt: iso(now - 6 * 24 * H - 2 * H),
    summaryStatus: "ready",
    summaryAt: iso(now - 6 * 24 * H - 0.4 * H),
    stats: {
      participants: 24,
      messages: 131,
      posters: 17,
      reactions: 203,
      reactors: 21,
      engagedPct: 79,
    },
    recapUp: 12,
    recapDown: 1,
    summary:
      "The group circled around whether courage is something we have or something we practise.\n\n- Several people argued that courage is built in small, repeated choices - speaking up in a meeting, making a hard phone call - rather than in rare dramatic moments.\n- One view held that fear never goes away; what changes with practice is how long we hesitate before acting anyway.\n- Others pushed back: some situations call for courage nobody could have rehearsed, so habit can't be the whole story.\n\n**Takeaways:** pick one small act this week that you'd normally avoid, and notice what the hesitation feels like. Several participants planned to compare notes at their next meeting.\n\n**Open question:** is there a difference between courage and recklessness, and does practice help tell them apart?",
  },
  older1: {
    id: "01JLIVE0000000000000000005",
    title: "Can you be happy alone?",
    description: null,
    chapterIds: ["c1", "c2", "c3", "c4", "c5"],
    startAt: iso(now - 20 * 24 * H),
    endAt: iso(now - 20 * 24 * H + 1.5 * H),
    createdBy: "admin1",
    createdAt: iso(now - 25 * 24 * H),
    updatedAt: iso(now - 20 * 24 * H),
    summaryStatus: "ready",
    summary: "A lively one.",
    stats: {
      participants: 61,
      messages: 212,
      posters: 38,
      reactions: 540,
      reactors: 49,
      engagedPct: 84,
    },
    recapUp: 27,
    recapDown: 2,
  },
  older2: {
    id: "01JLIVE0000000000000000006",
    title: "Work, rest and the examined life",
    description: null,
    chapterIds: ["c5", "c6"],
    startAt: iso(now - 34 * 24 * H),
    endAt: iso(now - 34 * 24 * H + H),
    createdBy: "admin1",
    createdAt: iso(now - 40 * 24 * H),
    updatedAt: iso(now - 34 * 24 * H),
    summaryStatus: "ready",
    summary: "Quiet but deep.",
    stats: {
      participants: 14,
      messages: 88,
      posters: 11,
      reactions: 96,
      reactors: 12,
      engagedPct: 93,
    },
    recapUp: 9,
    recapDown: 0,
  },
  older3: {
    id: "01JLIVE0000000000000000007",
    title: "What do we owe strangers?",
    description: null,
    chapterIds: ["c1", "c2", "c3"],
    startAt: iso(now - 48 * 24 * H),
    endAt: iso(now - 48 * 24 * H + 2 * H),
    createdBy: "admin1",
    createdAt: iso(now - 50 * 24 * H),
    updatedAt: iso(now - 48 * 24 * H),
    summaryStatus: "skipped",
    stats: { participants: 9, messages: 3, posters: 2, reactions: 1, reactors: 1, engagedPct: 22 },
  },
  canceled: {
    id: "01JLIVE0000000000000000004",
    title: "Friendship and honesty",
    description: null,
    chapterIds: ["c1", "c3"],
    startAt: iso(now + 5 * 24 * H),
    endAt: iso(now + 5 * 24 * H + H),
    createdBy: "admin1",
    createdAt: iso(now - 24 * H),
    updatedAt: iso(now - 2 * H),
    canceledAt: iso(now - 2 * H),
  },
};
const statusOf = (s) =>
  s.canceledAt
    ? "canceled"
    : Date.now() < Date.parse(s.startAt)
      ? "scheduled"
      : Date.now() < Date.parse(s.endAt)
        ? "live"
        : "ended";
const view = (s) => ({ ...s, status: statusOf(s), chapters: chapterView(s.chapterIds) });

const ME = { sub: "me", id: "me", name: "Jordan Lee", chapter: "Toronto", role: "member" };
const people = [
  { id: "u2", name: "Priya Natarajan", chapter: "Toronto", role: "member" },
  { id: "u3", name: "Marc Tremblay", chapter: "Montréal", role: "leader" },
  { id: "u4", name: "Camille Dubois", chapter: "Paris", role: "member" },
  { id: "u5", name: "Samuel Okafor", chapter: "Toronto", role: "member" },
];
// Reactions are kept as "who" here (like the real store) and shaped to
// counts + the viewer's own on the way out, as api/src/live/repo.ts's
// toWire does.
function wire(m, viewerId) {
  const counts = {};
  const mine = [];
  for (const [r, ids] of Object.entries(m.reactions ?? {})) {
    if (ids.length) counts[r] = ids.length;
    if (viewerId && ids.includes(viewerId)) mine.push(r);
  }
  const { editedBy, ...rest } = m;
  return {
    ...rest,
    ...(editedBy && editedBy !== m.senderId ? { editedByModerator: true } : {}),
    reactions: counts,
    ...(viewerId ? { myReactions: mine } : {}),
  };
}

let seq = 0;
function msg(p, text, minutesAgo, reactions = {}, extra = {}) {
  seq++;
  return {
    sessionId: sessions.live.id,
    id: `01JMSG${String(seq).padStart(20, "0")}`,
    senderId: p.id,
    senderName: p.name,
    senderProfilePictureUrl: null,
    senderRole: p.role,
    senderChapterId: p.chapter === "Toronto" ? "c1" : p.chapter === "Montréal" ? "c2" : "c3",
    senderChapterName: p.chapter,
    text,
    sentAt: iso(now - minutesAgo * 60 * 1000),
    reactions,
    ...extra,
  };
}
const liveMessages = [
  msg(
    people[1],
    "Welcome everyone! Tonight's question: what does it mean to live well? Feel free to start with an example from your own week.",
    21,
    { heart: ["u2", "u4", "me"], thumbsUp: ["u5"] },
  ),
  msg(
    people[0],
    "For me it was finally taking a proper lunch break instead of eating at my desk. Tiny thing, but it felt like living rather than just getting through the day.",
    19,
    { heart: ["u3", "u4"], laugh: ["u5"] },
  ),
  msg(
    people[2],
    "Interesting - so living well is about attention, not about what you actually do?",
    18,
    { thinking: ["u2", "me", "u5"] },
  ),
  msg(
    ME,
    "I'd say both. Attention without any change in what you do just becomes noticing that you're unhappy.",
    16,
    { thumbsUp: ["u2", "u3", "u4"], peace: ["u4"] },
  ),
  msg(
    people[3],
    "Aristotle would say it's the activity that matters - you can't live well by accident.",
    14,
    { heart: ["u3"] },
    { editedAt: iso(now - 13 * 60 * 1000), editedBy: "u5" },
  ),
  msg(
    people[1],
    "Let's stay with Samuel's point: is there such a thing as living well by accident? Anyone have a counterexample?",
    9,
    { thumbsUp: ["me", "u2"] },
  ),
  msg(
    people[2],
    "",
    7,
    {},
    { deleted: true, senderId: "", senderName: "", senderChapterId: null, senderChapterName: null },
  ),
  msg(
    people[0],
    "Someone born into a good family, good health, good friends... they didn't choose any of it, but most people would say they live well.",
    5,
    { thinking: ["u3"], thumbsUp: ["u4", "u5"] },
  ),
  msg(
    people[3],
    "Having good things isn't the same as living well though. That's the whole point of the distinction.",
    3,
    {},
  ),
];
// Each page load starts from the same room - the timers below add to it.
const initialLive = liveMessages.map((m) => ({ ...m, reactions: { ...m.reactions } }));
const endedMessages = liveMessages.slice(0, 6).map((m) => ({
  ...m,
  sessionId: sessions.ended.id,
  sentAt: iso(Date.parse(sessions.ended.startAt) + 10 * 60 * 1000),
}));

const profile = {
  userId: ME.sub,
  firstName: "Jordan",
  lastName: "Lee",
  displayName: ME.name,
  email: "jordan@example.com",
  phone: null,
  profilePictureUrl: null,
  hasCustomDisplayName: true,
  onboardingDone: true,
  introSeen: true,
  language: "en",
};

const notifications = [
  {
    id: `live-started-${sessions.live.id}`,
    userId: ME.sub,
    type: "live_session_started",
    title: `${sessions.live.title} is live now.`,
    body: "Join the online session.",
    link: `/live/${sessions.live.id}`,
    read: false,
    createdAt: sessions.live.startAt,
  },
  {
    id: "meeting-today-c1",
    userId: ME.sub,
    type: "meeting_today",
    title: "Toronto is meeting today.",
    body: "Confirm your attendance.",
    link: "/chapters/c1/meetings/2026-10-29",
    read: true,
    createdAt: iso(now - 9 * H),
  },
  {
    id: `live-summary-${sessions.ended.id}`,
    userId: ME.sub,
    type: "live_session_summary",
    title: `Summary ready: ${sessions.ended.title}`,
    body: "Read what was discussed in the online session.",
    link: `/live/${sessions.ended.id}`,
    read: true,
    createdAt: sessions.ended.summaryAt,
  },
];

const meeting = (chapterId, daysAhead) => ({
  chapterId,
  date: iso(now + daysAhead * 24 * H).slice(0, 10),
  time: "19:00",
  address: "Toronto Reference Library, 789 Yonge St",
  instructions: null,
  source: "recurring",
  status: "scheduled",
  rsvped: true,
  rsvpCount: 14,
  rsvpSettings: {
    capacity: null,
    waitlist: false,
    autoPromote: false,
    closeHoursBefore: null,
    lateCancelHours: 0,
    checkIn: false,
  },
  spotsLeft: null,
  waitlistCount: 0,
  waitlistPosition: null,
  rsvpsClosed: false,
  effectiveTopic: null,
  materialized: false,
});

// --- API -------------------------------------------------------------------

// ?as=admin makes the caller an Admin (the page decides that from the JWT;
// the mock only needs it for canModerate and the canceled session).
function isAdmin(req) {
  const auth = req.headers.authorization ?? "";
  try {
    const payload = JSON.parse(Buffer.from(auth.split(".")[1], "base64url").toString());
    return (payload["cognito:groups"] ?? []).includes("Admins");
  } catch {
    return false;
  }
}

const json = (res, status, body) => {
  res.writeHead(status, {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "access-control-allow-headers": "authorization,content-type",
    "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
  });
  res.end(JSON.stringify(body));
};

const unknown = new Set();
http
  .createServer(async (req, res) => {
    if (req.method === "OPTIONS") return json(res, 204, {});
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    const admin = isAdmin(req);
    let body = "";
    for await (const chunk of req) body += chunk;
    const parsed = body ? JSON.parse(body) : {};

    if (p === "/me/profile") return json(res, 200, profile);
    if (p === "/me/notifications") return json(res, 200, notifications);
    if (p.startsWith("/me/notifications/")) return json(res, 204, {});
    if (p === "/me/inbox") return json(res, 200, { entries: [], unreadCount: 0 });
    if (p === "/me/leaderships") return json(res, 200, []);
    if (p === "/me/memberships") return json(res, 200, ["c1"]);
    if (p === "/me/pending-reports" || p === "/me/pending-reviews") return json(res, 200, []);
    if (p === "/feature-flags")
      return json(res, 200, {
        donations: false,
        topicSuggestions: false,
        meetingInstructions: false,
        banishment: false,
        reporting: false,
      });
    if (p === "/stats/last-week") return json(res, 200, { attendance: 812, countries: 14 });
    if (p === "/chapters") return json(res, 200, chapters);
    const chapterMatch = /^\/chapters\/([^/]+)(\/.*)?$/.exec(p);
    if (chapterMatch) {
      const [, id, rest = ""] = chapterMatch;
      const c = chapters.find((x) => x.id === id);
      if (!c) return json(res, 404, { error: "Not found" });
      if (rest === "") return json(res, 200, c);
      if (rest === "/membership")
        return json(res, 200, {
          chapterId: id,
          userId: ME.sub,
          userName: ME.name,
          role: "member",
          mutedByLeader: false,
          selfMuted: false,
          joinedAt: "2025-03-01T00:00:00.000Z",
        });
      if (rest === "/meetings") return json(res, 200, id === "c1" ? [meeting(id, 3)] : []);
      if (rest === "/meetings/past") return json(res, 200, []);
      if (rest === "/messages") return json(res, 200, { messages: [], nextCursor: undefined });
      if (rest === "/facilitators")
        return json(res, 200, [
          { userId: "u3", userName: "Marc Tremblay", profilePictureUrl: null },
        ]);
      if (rest === "/recurrence")
        return json(res, 200, {
          chapterId: id,
          dayOfWeek: 4,
          time: "19:00",
          address: c.defaultMeetingAddress,
        });
      if (rest === "/topic") return json(res, 404, { error: "No topic" });
      if (rest === "/members") return json(res, 200, []);
      return json(res, 200, []);
    }

    if (p === "/live-sessions/leaderboard") {
      return json(
        res,
        200,
        Object.values(sessions)
          .filter((s) => !s.canceledAt && statusOf(s) === "ended")
          .map((s) => ({ ...view(s), canOpen: s.chapterIds.includes("c1") || admin })),
      );
    }
    if (p === "/live-sessions" && req.method === "GET") {
      const all = Object.values(sessions).filter((s) => admin || !s.canceledAt);
      const chapterId = url.searchParams.get("chapterId");
      return json(
        res,
        200,
        all.filter((s) => !chapterId || s.chapterIds.includes(chapterId)).map(view),
      );
    }
    if (p === "/live-sessions" && req.method === "POST") {
      return json(
        res,
        201,
        view({ ...sessions.scheduled, ...parsed, id: "01JLIVE0000000000000000009" }),
      );
    }
    const liveMatch = /^\/live-sessions\/([^/]+)(\/.*)?$/.exec(p);
    if (liveMatch) {
      const [, id, rest = ""] = liveMatch;
      const s = Object.values(sessions).find((x) => x.id === id);
      if (!s) return json(res, 404, { error: "Session not found" });
      if (rest === "" && req.method === "GET")
        return json(res, 200, {
          ...view(s),
          connected: statusOf(s) === "live" ? 37 : 0,
          canModerate: admin,
          muted: false,
          myChapterId: "c1",
          recapVotes: { up: s.recapUp ?? 0, down: s.recapDown ?? 0 },
          myRecapVote: s.myVote ?? null,
        });
      if (rest === "/recap-vote") {
        const prev = s.myVote ?? null;
        s.recapUp = (s.recapUp ?? 0) + (parsed.vote === "up" ? 1 : 0) - (prev === "up" ? 1 : 0);
        s.recapDown =
          (s.recapDown ?? 0) + (parsed.vote === "down" ? 1 : 0) - (prev === "down" ? 1 : 0);
        s.myVote = parsed.vote;
        return json(res, 200, { up: s.recapUp, down: s.recapDown, mine: s.myVote });
      }
      if (rest === "" && (req.method === "PUT" || req.method === "DELETE"))
        return json(res, 200, view(s));
      if (rest === "/messages" && req.method === "GET") {
        const list = s === sessions.live ? liveMessages : s === sessions.ended ? endedMessages : [];
        const since = url.searchParams.get("since");
        if (!since && s === sessions.live) {
          seq = initialLive.length + 1;
          liveMessages.splice(
            0,
            liveMessages.length,
            ...initialLive.map((m) => ({ ...m, reactions: { ...m.reactions } })),
          );
        }
        const fresh = since ? list.filter((m) => m.id > since) : list;
        return json(res, 200, {
          messages: fresh.map((m) => wire(m, ME.sub)),
          nextCursor: fresh.at(-1)?.id,
          changed: [],
        });
      }
      if (rest === "/messages" && req.method === "POST") {
        const m = msg(ME, parsed.text, 0);
        liveMessages.push(m);
        broadcast({ type: "message", message: wire(m), connected: 37 });
        return json(res, 201, { ...wire(m, ME.sub), connected: 37 });
      }
      const reactMatch = /^\/messages\/([^/]+)\/reactions$/.exec(rest);
      if (reactMatch) {
        const m = liveMessages.find((x) => x.id === reactMatch[1]);
        const ids = new Set(m.reactions[parsed.reaction] ?? []);
        if (parsed.on) ids.add(ME.sub);
        else ids.delete(ME.sub);
        m.reactions = { ...m.reactions, [parsed.reaction]: [...ids] };
        broadcast({ type: "message.updated", message: wire(m), connected: 37 });
        return json(res, 200, wire(m, ME.sub));
      }
      return json(res, 200, view(s));
    }

    if (!unknown.has(p)) {
      unknown.add(p);
      console.log("mock: unhandled", req.method, p);
    }
    return json(res, 200, []);
  })
  .listen(4000);

// --- WebSocket -------------------------------------------------------------

const wss = new WebSocketServer({ port: 4001 });
const clients = new Set();
function broadcast(event) {
  const data = JSON.stringify(event);
  for (const ws of clients) if (ws.readyState === 1) ws.send(data);
}
wss.on("connection", (ws, req) => {
  console.log("ws connect", new Date().toISOString(), req.url.slice(0, 60));
  ws.on("close", () => console.log("ws close", new Date().toISOString()));
  clients.add(ws);
  ws.on("close", () => clients.delete(ws));
  // A little life in the room: someone reacts, then someone speaks.
  setTimeout(() => {
    const m = liveMessages[liveMessages.length - 1];
    m.reactions = { ...m.reactions, heart: ["u2", "u3"] };
    broadcast({ type: "message.updated", message: wire(m), connected: 38 });
  }, 1500);
  setTimeout(() => {
    const m = msg(
      people[2],
      "Right - maybe living well is what you do with good fortune, not the fortune itself.",
      0,
      {},
    );
    liveMessages.push(m);
    broadcast({ type: "message", message: wire(m), connected: 38 });
  }, 2500);
});

// --- Static web app --------------------------------------------------------

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".webmanifest": "application/manifest+json",
};
const fontCss = [
  "inter/400.css",
  "inter/500.css",
  "inter/600.css",
  "inter/700.css",
  "inter/800.css",
  "manrope/500.css",
  "manrope/600.css",
  "manrope/700.css",
  "manrope/800.css",
]
  .map((f) =>
    fs
      .readFileSync(path.join(FONTS, f), "utf8")
      .replace(/url\(\.\/files\//g, `url(/__fonts/${f.split("/")[0]}/files/`),
  )
  .join("\n");
const indexHtml = fs
  .readFileSync(path.join(DIST, "index.html"), "utf8")
  .replace(
    /<link[^>]*fonts\.googleapis\.com\/css2[^>]*>/,
    '<link rel="stylesheet" href="/__fonts.css">',
  );

http
  .createServer((req, res) => {
    const p = new URL(req.url, "http://x").pathname;
    if (p === "/config.js") {
      res.writeHead(200, { "content-type": "text/javascript" });
      return res.end(
        `window.PHILOSOPHY_CONFIG = ${JSON.stringify({ apiUrl: "http://localhost:4000", wsUrl: "ws://localhost:4001", userPoolId: "x", userPoolClientId: "x", cognitoDomain: "x", region: "ca-central-1" })};`,
      );
    }
    if (p === "/__fonts.css") {
      res.writeHead(200, { "content-type": "text/css" });
      return res.end(fontCss);
    }
    if (p.startsWith("/__fonts/")) {
      const file = path.join(FONTS, p.slice("/__fonts/".length));
      if (fs.existsSync(file)) {
        res.writeHead(200, {
          "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
        });
        return res.end(fs.readFileSync(file));
      }
    }
    const file = path.join(DIST, p);
    if (p !== "/" && fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, {
        "content-type": MIME[path.extname(file)] ?? "application/octet-stream",
      });
      return res.end(fs.readFileSync(file));
    }
    res.writeHead(200, { "content-type": "text/html" });
    res.end(indexHtml);
  })
  .listen(5173);

console.log("mock up: web :5173, api :4000, ws :4001");
