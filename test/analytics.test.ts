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

describe("first reading window", () => {
  it("takes Zernio's first sync even when it comes hours after publishing", () => {
    const first = [{ syncedAt: "2026-12-22T20:34:22.000Z", views: 142, likes: 12, comments: 11, shares: 0, saves: 1 }, { syncedAt: "2026-12-23T00:35:46.000Z", views: 207, likes: 13, comments: 11, shares: 0, saves: 1 }];
    const w = windowsFromSamples("2026-12-22T17:13:16.000Z", first, Date.parse("2026-12-24T20:00:00Z"));
    expect(w.h1).toMatchObject({ views: 142, ageMinutes: 201 });
  });
  it("ignores a first reading older than 4 hours", () => {
    const late = [{ syncedAt: "2026-12-22T23:00:00.000Z", views: 200 }];
    expect(windowsFromSamples("2026-12-22T17:00:00.000Z", late, Date.parse("2026-12-24T20:00:00Z")).h1).toBeNull();
  });
});
