# Screenshots

Headless-browser screenshots of the web app, for checking a feature's UX
against the rest of the app without a deployed environment. Nothing here
talks to AWS: `mock-backend.mjs` serves the built `web/dist` with a
`config.js` that points at an in-process mock API (`:4000`) and mock
WebSocket (`:4001`), with fixture data for the screens being captured.

Built for the online-sessions feature (`capture.mjs` walks its screens:
Home and group-page panels, the session page in each state, the room
with reactions and the picker, moderation, the AI summary and transcript,
notifications, and the Admin list/schedule/edit screens - desktop and
phone). Add a section to `capture.mjs` and fixtures to `mock-backend.mjs`
for other features.

Chromium comes from `@sparticuz/chromium` (bundled in the npm package,
so no browser download is needed - it works on machines that can reach
the npm registry but not Playwright's CDN). Inter/Manrope are served
locally from `@fontsource/*` so the typography matches production even
offline.

```
npm run build --workspace web        # the bundle being captured
cd scripts/screenshots && npm install
npm run capture                      # writes /screenshot (or ../../screenshot if / isn't writable)
npm run devices                      # the device-lab pass, into /screenshot/devices
OUT=/tmp/shots npm run capture       # elsewhere
```

## Device-lab pass (`devices.mjs`)

Every online-sessions screen on twelve viewports - iPhone SE, 14, 15 Pro,
15 Plus; a 360×640 Android, a Galaxy A, a Pixel 7, a folded Galaxy Fold
(280px); iPad mini and an 800px Android tablet; an iPhone in landscape;
and a Pixel with the keyboard open - with each device's status bar /
notch / home indicator / gesture bar emulated the way Capacitor reports
them (`--safe-area-inset-*`). Besides a screenshot per page it runs
layout checks in the page: sideways scrolling, elements spilling past the
viewport, clipped text, tap targets under 24px, the chat log's height and
whether the composer is on screen, content hidden under the tab bar, the
leaderboard needing horizontal scroll, and page errors. Anything found is
printed (`!!` lines) and kept in `devices/report.json`; the run ends with
`N page renders, M with issues` - aim for 0. Takes about eight minutes.

This folder is deliberately **not** an npm workspace: its dependencies
(a 100 MB+ Chromium build) have no business in the app's lockfile.
