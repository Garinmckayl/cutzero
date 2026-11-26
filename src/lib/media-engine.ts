import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
} from "mediabunny";
import {
  buildExportConfig,
  getActiveClipAtTime,
  type MediaAsset,
  type TimelineState,
} from "@/store/timeline";

export async function probeMediaFile(file: File): Promise<MediaAsset> {
  const objectUrl = URL.createObjectURL(file);
  const input = new Input({
    source: new BlobSource(file),
    formats: ALL_FORMATS,
  });

  let durationSec = 0;
  let width = 1280;
  let height = 720;
  let fps = 30;
  let thumbnailUrl: string | undefined;

  try {
    durationSec = await input.computeDuration();
    const videoTrack = await input.getPrimaryVideoTrack();

    if (videoTrack) {
      width = videoTrack.displayWidth || width;
      height = videoTrack.displayHeight || height;

      try {
        const stats = await videoTrack.computePacketStats(120);
        if (stats.averagePacketRate && stats.averagePacketRate > 1) {
          fps = Math.round(stats.averagePacketRate);
        }
      } catch {
        // Keep default 30fps fallback
      }

      try {
        const sink = new CanvasSink(videoTrack, { width: 320 });
        const sample = await sink.getCanvas(Math.min(0.25, durationSec * 0.1));
        if (sample && sample.canvas instanceof HTMLCanvasElement) {
          thumbnailUrl = sample.canvas.toDataURL("image/jpeg", 0.72);
        } else if (sample && "convertToBlob" in sample.canvas) {
          const blob = await sample.canvas.convertToBlob({
            type: "image/jpeg",
            quality: 0.72,
          });
          thumbnailUrl = URL.createObjectURL(blob);
        }
      } catch {
        // Optional thumbnail
      }
    }
  } finally {
    input.dispose();
  }

  return {
    id: `asset_${crypto.randomUUID().slice(0, 8)}`,
    name: file.name,
    type: file.type || "video/mp4",
    sizeBytes: file.size,
    durationSec: durationSec > 0 ? durationSec : 5,
    width,
    height,
    fps,
    objectUrl,
    thumbnailUrl,
  };
}

async function seekVideoElement(
  video: HTMLVideoElement,
  timeSec: number
): Promise<void> {
  const clamped = Math.max(0, Math.min(timeSec, Math.max(0, video.duration - 0.01)));
  if (Math.abs(video.currentTime - clamped) < 0.004 && video.readyState >= 2) {
    return;
  }

  await new Promise<void>((resolve, reject) => {
    const onSeeked = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Failed to seek video frame during export"));
    };
    const cleanup = () => {
      video.removeEventListener("seeked", onSeeked);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("seeked", onSeeked, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.currentTime = clamped;
  });
}

async function loadVideoElement(url: string): Promise<HTMLVideoElement> {
  const video = document.createElement("video");
  video.src = url;
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";

  await new Promise<void>((resolve, reject) => {
    const onLoaded = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new Error("Could not decode source video for export"));
    };
    const cleanup = () => {
      video.removeEventListener("loadeddata", onLoaded);
      video.removeEventListener("error", onError);
    };
    video.addEventListener("loadeddata", onLoaded, { once: true });
    video.addEventListener("error", onError, { once: true });
    video.load();
  });

  return video;
}

export async function exportTimelineToMp4(
  state: TimelineState,
  onProgress?: (percent: number) => void
): Promise<Blob> {
  const config = buildExportConfig(state);
  if (config.totalFrames === 0) {
    throw new Error("Add at least one clip to the timeline before exporting.");
  }

  const canvas = document.createElement("canvas");
  canvas.width = config.width;
  canvas.height = config.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not initialize 2D canvas context for export.");
  }

  // Preload unique source video elements
  const videoByAssetId = new Map<string, HTMLVideoElement>();
  const uniqueAssetIds = new Set(config.clips.map((c) => c.assetId));
  for (const assetId of uniqueAssetIds) {
    const asset = state.assets[assetId];
    if (asset) {
      videoByAssetId.set(assetId, await loadVideoElement(asset.objectUrl));
    }
  }

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: "in-memory" }),
    target,
  });

  const videoSource = new CanvasSource(canvas, {
    codec: config.codec,
    bitrate: QUALITY_HIGH,
  });

  output.addVideoTrack(videoSource, { frameRate: config.fps });
  await output.start();

  const frameDuration = 1 / config.fps;

  for (let frameIdx = 0; frameIdx < config.totalFrames; frameIdx++) {
    const t = frameIdx * frameDuration;
    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, config.width, config.height);

    const active = getActiveClipAtTime(state, t);
    if (active) {
      const video = videoByAssetId.get(active.asset.id);
      if (video) {
        await seekVideoElement(video, active.sourceTimeSec);
        drawContain(ctx, video, config.width, config.height);
      }
    }

    await videoSource.add(t, frameDuration);
    if (onProgress) {
      onProgress(Math.min(99, Math.round(((frameIdx + 1) / config.totalFrames) * 100)));
    }
  }

  await output.finalize();
  if (onProgress) onProgress(100);

  if (!target.buffer) {
    throw new Error("MP4 export produced an empty buffer.");
  }

  return new Blob([target.buffer], { type: "video/mp4" });
}

export function drawContain(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  canvasWidth: number,
  canvasHeight: number
): void {
  const vw = video.videoWidth || canvasWidth;
  const vh = video.videoHeight || canvasHeight;
  const scale = Math.min(canvasWidth / vw, canvasHeight / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (canvasWidth - dw) / 2;
  const dy = (canvasHeight - dh) / 2;
  ctx.drawImage(video, dx, dy, dw, dh);
}
