import { beforeEach, describe, expect, it, vi } from "vitest";
import * as collationRepo from "../collation/repo.js";
import { handler } from "./generate-collation.js";

describe("generate-collation job handler", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("backdates by a day so a Monday-morning run still targets the week that just ended", async () => {
    const spy = vi.spyOn(collationRepo, "generateCollation").mockResolvedValue({
      weekId: "2026-W06",
      photos: [],
      generatedAt: "2026-02-09T06:00:00.000Z",
    });

    // Run "on" Monday 2026-02-09 06:00 UTC, as the cron does.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-02-09T06:00:00.000Z"));

    await handler();

    expect(spy).toHaveBeenCalledOnce();
    const passedNow = spy.mock.calls[0][0] as Date;
    // Should land on Sunday 2026-02-08, inside the week that just ended -
    // not Monday 2026-02-09, the week that's just starting.
    expect(passedNow.toISOString().slice(0, 10)).toBe("2026-02-08");

    vi.useRealTimers();
  });
});
