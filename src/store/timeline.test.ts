import { describe, expect, it } from "vitest";
import {
  addClipToTrack,
  addMediaAsset,
  buildExportConfig,
  createInitialTimeline,
  deleteClip,
  formatTimecode,
  getActiveClipAtTime,
  getClipDuration,
  getTimelineDuration,
  moveClip,
  setPlayhead,
  splitClipAtPlayhead,
  trimClip,
  type MediaAsset,
} from "./timeline";

function makeAsset(overrides?: Partial<MediaAsset>): MediaAsset {
  return {
    id: "asset_1",
    name: "demo.mp4",
    type: "video/mp4",
    sizeBytes: 4_200_000,
    durationSec: 10,
    width: 1920,
    height: 1080,
    fps: 30,
    objectUrl: "blob:demo-1",
    ...overrides,
  };
}

describe("CutZero timeline store", () => {
  it("adopts first asset resolution (even-aligned) and appends clips sequentially", () => {
    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ width: 1281, height: 721, fps: 24 }));
    expect(state.resolution).toEqual({ width: 1280, height: 720 });
    expect(state.fps).toBe(24);

    state = addClipToTrack(state, "asset_1", { clipId: "c1" });
    state = addClipToTrack(state, "asset_1", { clipId: "c2" });

    expect(state.clips).toHaveLength(2);
    expect(state.clips[0].startTimeSec).toBe(0);
    expect(state.clips[1].startTimeSec).toBe(10);
    expect(getTimelineDuration(state)).toBe(20);
  });

  it("splits a clip cleanly at the playhead and selects the right half", () => {
    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ durationSec: 10 }));
    state = addClipToTrack(state, "asset_1", { clipId: "c1" });
    state = setPlayhead(state, 4);
    state = splitClipAtPlayhead(state, { rightClipId: "c2" });

    expect(state.clips).toHaveLength(2);
    expect(state.clips[0]).toMatchObject({
      id: "c1",
      startTimeSec: 0,
      trimStartSec: 0,
      trimEndSec: 4,
    });
    expect(state.clips[1]).toMatchObject({
      id: "c2",
      startTimeSec: 4,
      trimStartSec: 4,
      trimEndSec: 10,
    });
    expect(state.selectedClipId).toBe("c2");
    expect(getTimelineDuration(state)).toBe(10);
  });

  it("refuses to split too close to clip edges", () => {
    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ durationSec: 5 }));
    state = addClipToTrack(state, "asset_1", { clipId: "c1" });
    state = setPlayhead(state, 0.02);

    const unchanged = splitClipAtPlayhead(state);
    expect(unchanged.clips).toHaveLength(1);
  });

  it("trims start and end handles while preserving minimum clip duration", () => {
    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ durationSec: 8 }));
    state = addClipToTrack(state, "asset_1", { clipId: "c1" });

    state = trimClip(state, "c1", "start", 2);
    expect(state.clips[0].startTimeSec).toBe(2);
    expect(state.clips[0].trimStartSec).toBe(2);
    expect(getClipDuration(state.clips[0])).toBe(6);

    state = trimClip(state, "c1", "end", -3);
    expect(state.clips[0].trimEndSec).toBe(5);
    expect(getClipDuration(state.clips[0])).toBe(3);

    // Over-trimming clamps to MIN_CLIP_DURATION_SEC
    state = trimClip(state, "c1", "end", -10);
    expect(getClipDuration(state.clips[0])).toBeCloseTo(0.1, 3);
  });

  it("moves and deletes clips while clamping playhead", () => {
    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ durationSec: 6 }));
    state = addClipToTrack(state, "asset_1", { clipId: "c1" });
    state = moveClip(state, "c1", 2.5);
    expect(state.clips[0].startTimeSec).toBe(2.5);

    state = setPlayhead(state, 5);
    const active = getActiveClipAtTime(state, 5);
    expect(active?.clip.id).toBe("c1");
    expect(active?.sourceTimeSec).toBe(2.5);

    state = deleteClip(state, "c1");
    expect(state.clips).toHaveLength(0);
    expect(state.playheadSec).toBe(0);
  });

  it("formats MM:SS.ff timecodes and builds valid WebCodecs export config", () => {
    expect(formatTimecode(0, 30)).toBe("00:00.00");
    expect(formatTimecode(65.5, 30)).toBe("01:05.15");

    let state = createInitialTimeline();
    state = addMediaAsset(state, makeAsset({ durationSec: 4, width: 1280, height: 720, fps: 30 }));
    state = addClipToTrack(state, "asset_1", { clipId: "c1" });
    state = trimClip(state, "c1", "end", -1);

    const config = buildExportConfig(state);
    expect(config).toMatchObject({
      width: 1280,
      height: 720,
      fps: 30,
      durationSec: 3,
      totalFrames: 90,
      codec: "avc",
    });
  });
});
