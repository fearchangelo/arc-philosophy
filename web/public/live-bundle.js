// Loads the app's current bundle into a group/meeting page snapshot.
//
// api/src/chapters/og-snapshot.ts writes a copy of index.html per group
// and per meeting (for link previews) and swaps the build's content-hashed
// <script>/<link> tags for a reference to this file, so a snapshot never
// pins the deploy it was copied from: this reads the live index.html
// (no-cache) and adds whatever bundle it references now. A static file
// rather than an inline script so the site's Content-Security-Policy
// (infra/lib/constructs/web-frontend.ts: scripts from this origin only)
// allows it without a per-snapshot hash.
fetch("/index.html", { cache: "no-store" })
  .then((r) => r.text())
  .then((html) => {
    const live = new DOMParser().parseFromString(html, "text/html");
    live
      .querySelectorAll('script[type="module"][src^="/assets/"], link[href^="/assets/"]')
      .forEach((el) => {
        const copy = document.createElement(el.tagName);
        for (const attr of el.attributes) copy.setAttribute(attr.name, attr.value);
        document.head.appendChild(copy);
      });
  });
