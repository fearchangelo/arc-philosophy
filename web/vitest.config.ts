import { defineConfig } from "vitest/config";

// Pure helpers only (lib/, i18n/) - no DOM. Component behaviour is covered
// by the Playwright suite against the live site (e2e/).
export default defineConfig({
  test: { include: ["src/**/*.test.ts"], environment: "node" },
});
