export interface MediaAsset {
  id: string;
  name: string;
  type: string;
  sizeBytes: number;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  objectUrl: string;
  thumbnailUrl?: string;
}

export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: string;
  name: string;
  /** Position on the timeline (seconds) */
  startTimeSec: number;
  /** Trim-in offset inside the source asset (seconds) */
  trimStartSec: number;
  /** Trim-out offset inside the source asset (seconds) */
  trimEndSec: number;
  /** Total duration of the underlying media asset (seconds) */
  sourceDurationSec: number;
}

export interface TimelineTrack {
  id: string;
  name: string;
  kind: "video" | "audio";
  muted: boolean;
}

export interface TimelineState {
  assets: Record<string, MediaAsset>;
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  playheadSec: number;
  selectedClipId: string | null;
  fps: number;
  resolution: {
    width: number;
    height: number;
  };
}

export interface ExportConfig {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  totalFrames: number;
  codec: "avc";
  clips: TimelineClip[];
}

export const MIN_CLIP_DURATION_SEC = 0.1;

export function createInitialTimeline(): TimelineState {
  return {
    assets: {},
    tracks: [
      { id: "v1", name: "V1 · Main Video", kind: "video", muted: false },
    ],
    clips: [],
    playheadSec: 0,
    selectedClipId: null,
    fps: 30,
    resolution: { width: 1280, height: 720 },
  };
}

export function getClipDuration(clip: TimelineClip): number {
  return Math.max(0, roundTime(clip.trimEndSec - clip.trimStartSec));
}

export function getClipEndTime(clip: TimelineClip): number {
  return roundTime(clip.startTimeSec + getClipDuration(clip));
}

export function getTimelineDuration(state: TimelineState): number {
  if (state.clips.length === 0) return 0;
  return state.clips.reduce(
    (max, clip) => Math.max(max, getClipEndTime(clip)),
    0
  );
}

export function addMediaAsset(
  state: TimelineState,
  asset: MediaAsset
): TimelineState {
  const isFirstAsset = Object.keys(state.assets).length === 0;
  return {
    ...state,
    assets: {
      ...state.assets,
      [asset.id]: asset,
    },
    fps: isFirstAsset && asset.fps > 0 ? Math.round(asset.fps) : state.fps,
    resolution:
      isFirstAsset && asset.width > 0 && asset.height > 0
        ? {
            width: ensureEven(asset.width),
            height: ensureEven(asset.height),
          }
        : state.resolution,
  };
}

export function addClipToTrack(
  state: TimelineState,
  assetId: string,
  options?: { trackId?: string; startTimeSec?: number; clipId?: string }
): TimelineState {
  const asset = state.assets[assetId];
  if (!asset) return state;

  const trackId = options?.trackId ?? state.tracks[0]?.id ?? "v1";
  const trackClips = state.clips.filter((c) => c.trackId === trackId);
  const defaultStart = trackClips.reduce(
    (end, clip) => Math.max(end, getClipEndTime(clip)),
    0
  );

  const newClip: TimelineClip = {
    id: options?.clipId ?? generateId("clip"),
    assetId: asset.id,
    trackId,
    name: asset.name,
    startTimeSec: roundTime(Math.max(0, options?.startTimeSec ?? defaultStart)),
    trimStartSec: 0,
    trimEndSec: roundTime(Math.max(MIN_CLIP_DURATION_SEC, asset.durationSec)),
    sourceDurationSec: roundTime(
      Math.max(MIN_CLIP_DURATION_SEC, asset.durationSec)
    ),
  };

  return {
    ...state,
    clips: sortClips([...state.clips, newClip]),
    selectedClipId: newClip.id,
  };
}

export function setPlayhead(
  state: TimelineState,
  timeSec: number
): TimelineState {
  const duration = getTimelineDuration(state);
  const clamped =
    duration > 0
      ? Math.min(Math.max(0, timeSec), duration)
      : Math.max(0, timeSec);
  return {
    ...state,
    playheadSec: roundTime(clamped),
  };
}

export function selectClip(
  state: TimelineState,
  clipId: string | null
): TimelineState {
  return {
    ...state,
    selectedClipId: clipId,
  };
}

export function trimClip(
  state: TimelineState,
  clipId: string,
  edge: "start" | "end",
  deltaSec: number
): TimelineState {
  const nextClips = state.clips.map((clip) => {
    if (clip.id !== clipId) return clip;

    if (edge === "start") {
      const maxTrimStart = clip.trimEndSec - MIN_CLIP_DURATION_SEC;
      const nextTrimStart = clamp(
        clip.trimStartSec + deltaSec,
        0,
        maxTrimStart
      );
      const appliedDelta = nextTrimStart - clip.trimStartSec;
      const nextStartTime = Math.max(0, clip.startTimeSec + appliedDelta);
      return {
        ...clip,
        startTimeSec: roundTime(nextStartTime),
        trimStartSec: roundTime(nextTrimStart),
      };
    }

    const minTrimEnd = clip.trimStartSec + MIN_CLIP_DURATION_SEC;
    const nextTrimEnd = clamp(
      clip.trimEndSec + deltaSec,
      minTrimEnd,
      clip.sourceDurationSec
    );
    return {
      ...clip,
      trimEndSec: roundTime(nextTrimEnd),
    };
  });

  return {
    ...state,
    clips: sortClips(nextClips),
  };
}

export function moveClip(
  state: TimelineState,
  clipId: string,
  newStartTimeSec: number
): TimelineState {
  const clampedStart = roundTime(Math.max(0, newStartTimeSec));
  const nextClips = state.clips.map((clip) =>
    clip.id === clipId ? { ...clip, startTimeSec: clampedStart } : clip
  );
  return {
    ...state,
    clips: sortClips(nextClips),
  };
}

export function splitClipAtPlayhead(
  state: TimelineState,
  options?: { clipId?: string; rightClipId?: string }
): TimelineState {
  const target =
    (options?.clipId
      ? state.clips.find((c) => c.id === options.clipId)
      : state.selectedClipId
        ? state.clips.find((c) => c.id === state.selectedClipId)
        : undefined) ??
    state.clips.find(
      (c) =>
        state.playheadSec > c.startTimeSec &&
        state.playheadSec < getClipEndTime(c)
    );

  if (!target) return state;

  const offsetInClip = roundTime(state.playheadSec - target.startTimeSec);
  const clipDur = getClipDuration(target);

  if (
    offsetInClip < MIN_CLIP_DURATION_SEC ||
    clipDur - offsetInClip < MIN_CLIP_DURATION_SEC
  ) {
    return state;
  }

  const splitSourceTime = roundTime(target.trimStartSec + offsetInClip);

  const leftClip: TimelineClip = {
    ...target,
    trimEndSec: splitSourceTime,
  };

  const rightClip: TimelineClip = {
    ...target,
    id: options?.rightClipId ?? generateId("clip"),
    startTimeSec: roundTime(state.playheadSec),
    trimStartSec: splitSourceTime,
  };

  const nextClips = state.clips.flatMap((c) =>
    c.id === target.id ? [leftClip, rightClip] : [c]
  );

  return {
    ...state,
    clips: sortClips(nextClips),
    selectedClipId: rightClip.id,
  };
}

export function deleteClip(
  state: TimelineState,
  clipId?: string
): TimelineState {
  const idToDelete = clipId ?? state.selectedClipId;
  if (!idToDelete) return state;

  const nextClips = state.clips.filter((c) => c.id !== idToDelete);
  const nextDuration = nextClips.reduce(
    (max, clip) => Math.max(max, getClipEndTime(clip)),
    0
  );

  return {
    ...state,
    clips: nextClips,
    selectedClipId:
      state.selectedClipId === idToDelete ? null : state.selectedClipId,
    playheadSec:
      nextDuration > 0 ? Math.min(state.playheadSec, nextDuration) : 0,
  };
}

export interface ActiveClipSample {
  clip: TimelineClip;
  asset: MediaAsset;
  sourceTimeSec: number;
}

export function getActiveClipAtTime(
  state: TimelineState,
  timeSec: number
): ActiveClipSample | null {
  for (let i = state.clips.length - 1; i >= 0; i--) {
    const clip = state.clips[i];
    const end = getClipEndTime(clip);
    if (timeSec >= clip.startTimeSec && timeSec < end) {
      const asset = state.assets[clip.assetId];
      if (!asset) continue;
      const sourceTimeSec = roundTime(
        clip.trimStartSec + (timeSec - clip.startTimeSec)
      );
      return { clip, asset, sourceTimeSec };
    }
  }
  return null;
}

export function formatTimecode(timeSec: number, fps = 30): string {
  const safeTime = Math.max(0, timeSec);
  const safeFps = Math.max(1, Math.round(fps));
  const totalFrames = Math.floor(safeTime * safeFps + 1e-6);
  const frames = totalFrames % safeFps;
  const totalSeconds = Math.floor(totalFrames / safeFps);
  const seconds = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60);

  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}.${String(frames).padStart(2, "0")}`;
}

export function buildExportConfig(state: TimelineState): ExportConfig {
  const durationSec = getTimelineDuration(state);
  const fps = clamp(Math.round(state.fps || 30), 15, 60);
  const width = ensureEven(clamp(state.resolution.width || 1280, 320, 3840));
  const height = ensureEven(clamp(state.resolution.height || 720, 240, 2160));
  const totalFrames = Math.max(0, Math.ceil(durationSec * fps));

  return {
    width,
    height,
    fps,
    durationSec,
    totalFrames,
    codec: "avc",
    clips: sortClips(state.clips),
  };
}

function sortClips(clips: TimelineClip[]): TimelineClip[] {
  return [...clips].sort((a, b) => a.startTimeSec - b.startTimeSec);
}

function roundTime(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(Math.max(n, min), max);
}

function ensureEven(n: number): number {
  const rounded = Math.round(n);
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

function generateId(prefix: string): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}
