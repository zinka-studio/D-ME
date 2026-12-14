import { describe, expect, it } from "vitest";
import { windowsFromSamples } from "../src/zernio";

const published = "2026-12-13T17:05:41.000Z";
const samples = [
  { syncedAt: "2026-12-13T17:59:24.000Z", views: 73, likes: 1, comments: 0, shares: 0, saves: 0 },
  { syncedAt: "2026-12-13T22:44:40.000Z", views: 180, likes: 7, comments: 0, shares: 1, saves: 2 },
  { syncedAt: "2026-12-14T14:13:59.000Z", views: 247, likes: 9, comments: 0, shares: 1, saves: 2 },
  { syncedAt: "2026-12-14T18:59:20.000Z", views: 262, likes: 9, comments: 1, shares: 1, saves: 3 },
];

describe("windowsFromSamples", () => {
  it("picks the reading closest to each age and reports its real age", () => {
    const w = windowsFromSamples(published, samples, Date.parse("2026-12-14T20:00:00Z"));
    expect(w.h1).toMatchObject({ views: 73, ageMinutes: 54 });
    expect(w.h5).toMatchObject({ views: 180, interactions: 10, ageMinutes: 339 });
    expect(w.d1).toMatchObject({ views: 262, saves: 3 });
    expect(w.w1).toBeNull();
  });

  it("leaves a window empty when no reading is near it", () => {
    const w = windowsFromSamples(published, [samples[3]!], Date.parse("2026-12-20T20:00:00Z"));
    expect(w.h1).toBeNull();
    expect(w.h5).toBeNull();
    expect(w.d1).not.toBeNull();
  });
});
