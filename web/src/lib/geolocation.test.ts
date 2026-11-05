import { Geolocation } from "@capacitor/geolocation";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { currentPosition } from "./geolocation";

vi.mock("./platform", () => ({ isNativeApp: true }));
vi.mock("@capacitor/geolocation", () => ({
  Geolocation: {
    checkPermissions: vi.fn(),
    requestPermissions: vi.fn(),
    getCurrentPosition: vi.fn(),
  },
}));

const position = { coords: { latitude: 49.28, longitude: -123.12 } };
const near = { lat: 49.28, lng: -123.12 };

describe("currentPosition in the app", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(Geolocation.getCurrentPosition).mockResolvedValue(position as never);
  });

  it("asks once, then uses the position when the user allows it", async () => {
    vi.mocked(Geolocation.checkPermissions).mockResolvedValue({
      location: "prompt",
      coarseLocation: "prompt",
    });
    vi.mocked(Geolocation.requestPermissions).mockResolvedValue({
      location: "granted",
      coarseLocation: "granted",
    });

    await expect(currentPosition()).resolves.toEqual(near);
    expect(Geolocation.requestPermissions).toHaveBeenCalledTimes(1);
  });

  it("accepts Android's Approximate choice, which grants only coarse location", async () => {
    vi.mocked(Geolocation.checkPermissions).mockResolvedValue({
      location: "prompt",
      coarseLocation: "prompt",
    });
    vi.mocked(Geolocation.requestPermissions).mockResolvedValue({
      location: "denied",
      coarseLocation: "granted",
    });

    await expect(currentPosition()).resolves.toEqual(near);
  });

  it("doesn't ask again once Approximate has been granted", async () => {
    vi.mocked(Geolocation.checkPermissions).mockResolvedValue({
      location: "prompt-with-rationale",
      coarseLocation: "granted",
    });

    await expect(currentPosition()).resolves.toEqual(near);
    expect(Geolocation.requestPermissions).not.toHaveBeenCalled();
  });

  it("settles on null when the user refuses", async () => {
    vi.mocked(Geolocation.checkPermissions).mockResolvedValue({
      location: "prompt",
      coarseLocation: "prompt",
    });
    vi.mocked(Geolocation.requestPermissions).mockResolvedValue({
      location: "denied",
      coarseLocation: "denied",
    });

    await expect(currentPosition()).resolves.toBeNull();
    expect(Geolocation.getCurrentPosition).not.toHaveBeenCalled();
  });

  it("doesn't re-prompt someone who already refused", async () => {
    vi.mocked(Geolocation.checkPermissions).mockResolvedValue({
      location: "denied",
      coarseLocation: "denied",
    });

    await expect(currentPosition()).resolves.toBeNull();
    expect(Geolocation.requestPermissions).not.toHaveBeenCalled();
  });

  it("settles on null when the phone's location services are off", async () => {
    vi.mocked(Geolocation.checkPermissions).mockRejectedValue(new Error("Location disabled"));

    await expect(currentPosition()).resolves.toBeNull();
  });
});
