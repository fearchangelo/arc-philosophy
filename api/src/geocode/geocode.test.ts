import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { geocodeCity } from "./geocode.js";

describe("geocodeCity", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a real identifying User-Agent, per Nominatim's usage policy", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify([{ lat: "45.5017", lon: "-73.5673" }]), { status: 200 }),
    );

    await geocodeCity("Montreal", "Canada");

    const [, init] = vi.mocked(fetch).mock.calls[0];
    const headers = init?.headers as Record<string, string>;
    expect(headers["User-Agent"]).toContain("arc-philosophy");
  });

  it("returns the first result's coordinates as numbers", async () => {
    vi.mocked(fetch).mockResolvedValue(
      new Response(JSON.stringify([{ lat: "45.5017", lon: "-73.5673" }]), { status: 200 }),
    );

    const result = await geocodeCity("Montreal", "Canada");

    expect(result).toEqual({ lat: 45.5017, lng: -73.5673 });
  });

  it("returns undefined when nothing matches", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));

    expect(await geocodeCity("Nowhereville", "Nowhere")).toBeUndefined();
  });

  it("throws when the request itself fails", async () => {
    vi.mocked(fetch).mockResolvedValue(new Response("", { status: 503 }));

    await expect(geocodeCity("Montreal", "Canada")).rejects.toThrow(/503/);
  });
});
