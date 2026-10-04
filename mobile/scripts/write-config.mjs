// The deployed web app gets its API/Cognito settings from /config.js,
// generated at deploy time (infra/lib/constructs/web-frontend.ts). The
// mobile apps bundle web/dist instead of loading the site, so they need a
// copy of that file in the bundle: this fetches the live one into
// web/dist/config.js before `cap sync` copies the bundle into ios/ and
// android/. Override the source with WEB_URL=https://... for another
// environment.
import { access, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const webUrl = process.env.WEB_URL ?? "https://d111111abcdef8.cloudfront.net";
const response = await fetch(`${webUrl}/config.js`, { cache: "no-store" });
if (!response.ok) throw new Error(`Could not fetch ${webUrl}/config.js: ${response.status}`);
const body = await response.text();
if (!body.includes("PHILOSOPHY_CONFIG")) throw new Error("Unexpected config.js contents");

// Android push needs Firebase's google-services.json baked into the build
// (mobile/README.md); without it, asking for a push token can crash the
// app, so the web code only tries when this says the file is there
// (web/src/lib/platform.ts's pushAvailable).
const androidPush = await access(
  fileURLToPath(new URL("../android/app/google-services.json", import.meta.url)),
).then(
  () => true,
  () => false,
);
const nativeFlags = `\nwindow.PHILOSOPHY_NATIVE = ${JSON.stringify({ androidPush })};\n`;

const target = fileURLToPath(new URL("../../web/dist/config.js", import.meta.url));
await writeFile(target, body + nativeFlags);
console.log(`Wrote ${target} from ${webUrl}/config.js`);
