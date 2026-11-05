import { defineConfig } from "vitest/config";

// Only the sources: a stale `dist/` from `npm run build` holds compiled
// copies of every test, which vitest 5 would otherwise run a second time.
export default defineConfig({
  test: { include: ["src/**/*.test.ts"] },
});
