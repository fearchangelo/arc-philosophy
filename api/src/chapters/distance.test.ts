import { describe, expect, it } from "vitest";
import { distanceKm } from "./distance.js";

describe("distanceKm", () => {
  it("is zero for the same point", () => {
    expect(distanceKm({ lat: 45.5, lng: -73.6 }, { lat: 45.5, lng: -73.6 })).toBeCloseTo(0, 5);
  });

  it("matches the known great-circle distance between Montreal and Toronto", () => {
    const montreal = { lat: 45.5017, lng: -73.5673 };
    const toronto = { lat: 43.6532, lng: -79.3832 };
    // Accepted reference value ~505 km.
    expect(distanceKm(montreal, toronto)).toBeCloseTo(505, -1);
  });

  it("is symmetric", () => {
    const a = { lat: 51.5074, lng: -0.1278 };
    const b = { lat: 48.8566, lng: 2.3522 };
    expect(distanceKm(a, b)).toBeCloseTo(distanceKm(b, a), 8);
  });
});
