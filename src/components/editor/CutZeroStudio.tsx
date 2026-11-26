"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import {
  Download,
  Film,
  Pause,
  Play,
  Plus,
  Scissors,
  SkipBack,
  Trash2,
  Upload,
} from "lucide-react";
import {
  addClipToTrack,
  addMediaAsset,
  createInitialTimeline,
  deleteClip,
  formatTimecode,
  getActiveClipAtTime,
  getClipDuration,
  getTimelineDuration,
  moveClip,
  selectClip,
  setPlayhead,
  splitClipAtPlayhead,
  trimClip,
  type TimelineState,
} from "@/store/timeline";
import {
  drawContain,
  exportTimelineToMp4,
  probeMediaFile,
} from "@/lib/media-engine";

const PIXELS_PER_SECOND = 64;

type DragAction =
  | { kind: "playhead" }
  | { kind: "move"; clipId: string; startX: number; initialStartSec: number }
  | { kind: "trim-start"; clipId: string; startX: number; lastDeltaSec: number }
  | { kind: "trim-end"; clipId: string; startX: number; lastDeltaSec: number };

export function CutZeroStudio() {
  const [timeline, setTimeline] = useState<TimelineState>(() =>
    createInitialTimeline()
  );
  const [isPlaying, setIsPlaying] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);
  const trackLaneRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragAction | null>(null);
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;

  const totalDurationSec = useMemo(
    () => getTimelineDuration(timeline),
    [timeline]
  );
  const assetList = useMemo(
    () => Object.values(timeline.assets),
    [timeline.assets]
  );

  // Sync preview video + canvas to current playhead
  const renderFrameAt = useCallback((state: TimelineState) => {
    const canvas = canvasRef.current;
    const video = previewVideoRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const { width, height } = state.resolution;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }

    ctx.fillStyle = "#09090b";
    ctx.fillRect(0, 0, width, height);

    const active = getActiveClipAtTime(state, state.playheadSec);
    if (!active || !video) return;

    if (video.dataset.assetId !== active.asset.id) {
      video.dataset.assetId = active.asset.id;
      video.src = active.asset.objectUrl;
      video.load();
    }

    const targetTime = Math.max(
      0,
      Math.min(active.sourceTimeSec, Math.max(0, active.asset.durationSec - 0.02))
    );

    if (Math.abs(video.currentTime - targetTime) > 0.04) {
      video.currentTime = targetTime;
    }

    if (video.readyState >= 2) {
      drawContain(ctx, video, width, height);
    }
  }, []);

  useEffect(() => {
    renderFrameAt(timeline);
  }, [timeline, renderFrameAt]);

  // Redraw canvas whenever the hidden video finishes seeking/loading
  useEffect(() => {
    const video = previewVideoRef.current;
    if (!video) return;
    const onFrameReady = () => renderFrameAt(timelineRef.current);
    video.addEventListener("seeked", onFrameReady);
    video.addEventListener("loadeddata", onFrameReady);
    return () => {
      video.removeEventListener("seeked", onFrameReady);
      video.removeEventListener("loadeddata", onFrameReady);
    };
  }, [renderFrameAt]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = (now - lastTs) / 1000;
      lastTs = now;

      setTimeline((prev) => {
        const dur = getTimelineDuration(prev);
        if (dur <= 0) {
          setIsPlaying(false);
          return prev;
        }
        const nextTime = prev.playheadSec + dt;
        if (nextTime >= dur) {
          setIsPlaying(false);
          return setPlayhead(prev, dur);
        }
        return setPlayhead(prev, nextTime);
      });

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Keyboard shortcuts: S (Split), Backspace/Delete (Delete), Space (Play/Pause)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      if (e.key === " " || e.code === "Space") {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key.toLowerCase() === "s" && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setTimeline((prev) => splitClipAtPlayhead(prev));
      } else if (e.key === "Backspace" || e.key === "Delete") {
        e.preventDefault();
        setTimeline((prev) => deleteClip(prev));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Mouse drag handlers for playhead, clip move, and trim handles
  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      const action = dragRef.current;
      if (!action) return;

      if (action.kind === "playhead") {
        const lane = trackLaneRef.current;
        if (!lane) return;
        const rect = lane.getBoundingClientRect();
        const x = Math.max(0, e.clientX - rect.left + lane.scrollLeft);
        setTimeline((prev) => setPlayhead(prev, x / PIXELS_PER_SECOND));
        return;
      }

      const dxPx = e.clientX - action.startX;
      const dxSec = dxPx / PIXELS_PER_SECOND;

      if (action.kind === "move") {
        setTimeline((prev) =>
          moveClip(prev, action.clipId, action.initialStartSec + dxSec)
        );
      } else if (action.kind === "trim-start" || action.kind === "trim-end") {
        const stepDelta = dxSec - action.lastDeltaSec;
        if (Math.abs(stepDelta) < 0.01) return;
        action.lastDeltaSec = dxSec;
        const edge = action.kind === "trim-start" ? "start" : "end";
        setTimeline((prev) => trimClip(prev, action.clipId, edge, stepDelta));
      }
    };

    const onMouseUp = () => {
      dragRef.current = null;
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, []);

  const handleImportFiles = useCallback(async (files: FileList | File[]) => {
    const list = Array.from(files).filter(
      (f) =>
        f.type.startsWith("video/") ||
        /\.(mp4|webm|mov|m4v)$/i.test(f.name)
    );
    if (list.length === 0) {
      setErrorMessage("Please drop or select an .mp4, .webm, or .mov video.");
      return;
    }

    setErrorMessage(null);
    setIsImporting(true);
    try {
      for (const file of list) {
        const asset = await probeMediaFile(file);
        setTimeline((prev) => {
          const withAsset = addMediaAsset(prev, asset);
          return addClipToTrack(withAsset, asset.id);
        });
      }
      setStatusMessage(
        `Imported ${list.length} clip${list.length > 1 ? "s" : ""} locally (0 bytes uploaded).`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : "Failed to read video file."
      );
    } finally {
      setIsImporting(false);
    }
  }, []);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (e.dataTransfer.files?.length) {
      void handleImportFiles(e.dataTransfer.files);
    }
  };

  const handleExportMp4 = async () => {
    if (timeline.clips.length === 0 || exportProgress !== null) return;
    setIsPlaying(false);
    setErrorMessage(null);
    setExportProgress(1);
    setStatusMessage("Encoding MP4 locally with WebCodecs...");

    try {
      const blob = await exportTimelineToMp4(timeline, (pct) => {
        setExportProgress(pct);
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `cutzero-export-${Date.now()}.mp4`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setStatusMessage(
        `Exported MP4 (${(blob.size / (1024 * 1024)).toFixed(2)} MB) — zero watermarks.`
      );
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : "WebCodecs MP4 export failed. Try Chrome, Edge, or Safari 16.4+."
      );
    } finally {
      setTimeout(() => setExportProgress(null), 900);
    }
  };

  const handleRulerMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
    const lane = trackLaneRef.current;
    if (!lane) return;
    const rect = lane.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left + lane.scrollLeft);
    setIsPlaying(false);
    setTimeline((prev) => setPlayhead(prev, x / PIXELS_PER_SECOND));
    dragRef.current = { kind: "playhead" };
  };

  const timelineWidthPx = Math.max(
    900,
    Math.ceil((totalDurationSec + 6) * PIXELS_PER_SECOND)
  );
  const rulerTicks = useMemo(() => {
    const maxSec = Math.max(15, Math.ceil(totalDurationSec + 5));
    return Array.from({ length: maxSec + 1 }, (_, i) => i);
  }, [totalDurationSec]);

  return (
    <div className="flex h-screen flex-col bg-[#09090b] text-zinc-100 select-none">
      {/* Hidden video element used as hardware-decoded frame source */}
      <video
        ref={previewVideoRef}
        muted
        playsInline
        preload="auto"
        className="hidden"
      />

      {/* Top Studio Bar */}
      <header className="flex h-13 shrink-0 items-center justify-between border-b border-zinc-800/80 bg-[#111114] px-4">
        <div className="flex items-center gap-3">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
            <Scissors className="h-4 w-4" />
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-sm font-semibold tracking-tight text-zinc-50">
              CutZero
            </span>
            <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
              v0.1 · WebCodecs
            </span>
          </div>
          <span className="hidden text-xs text-zinc-500 md:inline">
            {timeline.resolution.width}×{timeline.resolution.height} ·{" "}
            {timeline.fps} fps
          </span>
        </div>

        <div className="flex items-center gap-3">
          {exportProgress !== null && (
            <div className="flex items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900 px-3 py-1">
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full bg-emerald-400 transition-all"
                  style={{ width: `${exportProgress}%` }}
                />
              </div>
              <span className="font-mono text-[11px] text-emerald-300">
                {exportProgress}%
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportMp4}
            disabled={timeline.clips.length === 0 || exportProgress !== null}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5" />
            {exportProgress !== null ? "Exporting..." : "Export MP4"}
          </button>
        </div>
      </header>

      {/* Status / Error Banner */}
      {(errorMessage || statusMessage) && (
        <div
          className={`flex items-center justify-between border-b px-4 py-1.5 text-xs ${
            errorMessage
              ? "border-red-500/30 bg-red-500/10 text-red-200"
              : "border-zinc-800/70 bg-zinc-900/70 text-zinc-300"
          }`}
        >
          <span>{errorMessage ?? statusMessage}</span>
          <button
            type="button"
            onClick={() => {
              setErrorMessage(null);
              setStatusMessage(null);
            }}
            className="text-[11px] text-zinc-400 hover:text-zinc-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Workspace Split: Media Bin + Live Preview */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
        {/* Left: Media Bin */}
        <aside
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={`flex flex-col border-b border-zinc-800/80 bg-[#0d0d10] lg:col-span-3 lg:border-r lg:border-b-0 ${
            isDragOver ? "ring-2 ring-inset ring-emerald-400/60" : ""
          }`}
        >
          <div className="flex items-center justify-between border-b border-zinc-800/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
              <Film className="h-3.5 w-3.5 text-zinc-400" />
              Media Bin
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting}
              className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800/80 px-2 py-1 text-[11px] font-medium text-zinc-200 hover:bg-zinc-700"
            >
              <Upload className="h-3 w-3" />
              {isImporting ? "Reading..." : "Import"}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void handleImportFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
            {assetList.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex h-44 w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-700/80 bg-zinc-900/40 p-4 text-center transition hover:border-emerald-500/50 hover:bg-zinc-900/80"
              >
                <Upload className="h-6 w-6 text-zinc-400" />
                <p className="text-xs font-medium text-zinc-200">
                  Drop .mp4, .webm, or .mov here
                </p>
                <p className="text-[11px] text-zinc-500">
                  100% local · Zero cloud uploads
                </p>
              </button>
            ) : (
              assetList.map((asset) => (
                <div
                  key={asset.id}
                  className="group overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/70 transition hover:border-zinc-700"
                >
                  {asset.thumbnailUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.name}
                      className="h-24 w-full object-cover"
                    />
                  )}
                  <div className="flex items-center justify-between gap-2 p-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {asset.name}
                      </p>
                      <p className="font-mono text-[10px] text-zinc-500">
                        {formatTimecode(asset.durationSec, asset.fps)} ·{" "}
                        {asset.width}×{asset.height} · {asset.fps}fps
                      </p>
                    </div>
                    <button
                      type="button"
                      title="Append clip to timeline"
                      onClick={() =>
                        setTimeline((prev) => addClipToTrack(prev, asset.id))
                      }
                      className="shrink-0 rounded bg-zinc-800 p-1.5 text-zinc-300 hover:bg-emerald-500 hover:text-zinc-950"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </aside>

        {/* Center: Live Canvas Preview Player */}
        <section className="flex min-h-0 flex-col bg-[#09090b] lg:col-span-9">
          <div className="flex min-h-0 flex-1 items-center justify-center p-4">
            <div className="relative flex max-h-full max-w-full items-center justify-center overflow-hidden rounded-xl border border-zinc-800/90 bg-black shadow-2xl">
              <canvas
                ref={canvasRef}
                width={timeline.resolution.width}
                height={timeline.resolution.height}
                className="max-h-[48vh] w-auto max-w-full bg-black object-contain"
              />
              {timeline.clips.length === 0 && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 bg-black/60 text-center">
                  <p className="text-sm font-medium text-zinc-200">
                    Canvas Preview Ready
                  </p>
                  <p className="text-xs text-zinc-500">
                    Import a video clip to begin editing locally
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Transport Bar */}
          <div className="flex h-12 shrink-0 items-center justify-between border-t border-zinc-800/80 bg-[#111114] px-4">
            <div className="font-mono text-xs text-zinc-300">
              <span className="text-emerald-400">
                {formatTimecode(timeline.playheadSec, timeline.fps)}
              </span>
              <span className="mx-1.5 text-zinc-600">/</span>
              <span className="text-zinc-500">
                {formatTimecode(totalDurationSec, timeline.fps)}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                title="Jump to start"
                onClick={() => {
                  setIsPlaying(false);
                  setTimeline((prev) => setPlayhead(prev, 0));
                }}
                className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                title="Play / Pause (Space)"
                onClick={() => {
                  if (timeline.playheadSec >= totalDurationSec && totalDurationSec > 0) {
                    setTimeline((prev) => setPlayhead(prev, 0));
                  }
                  setIsPlaying((p) => !p);
                }}
                disabled={timeline.clips.length === 0}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-zinc-100 text-zinc-950 transition hover:bg-white disabled:opacity-40"
              >
                {isPlaying ? (
                  <Pause className="h-4 w-4" />
                ) : (
                  <Play className="h-4 w-4 translate-x-[1px]" />
                )}
              </button>
            </div>

            {/* Razor & Delete Actions */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setTimeline((prev) => splitClipAtPlayhead(prev))
                }
                disabled={timeline.clips.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-800/70 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
              >
                <Scissors className="h-3.5 w-3.5 text-amber-400" />
                Split <kbd className="font-mono text-[10px] text-zinc-400">S</kbd>
              </button>
              <button
                type="button"
                onClick={() => setTimeline((prev) => deleteClip(prev))}
                disabled={!timeline.selectedClipId}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700/80 bg-zinc-800/70 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-red-500/40 hover:bg-red-500/15 hover:text-red-200 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom: Interactive Timeline */}
      <section className="flex h-52 shrink-0 flex-col border-t border-zinc-800 bg-[#0d0d10]">
        <div className="flex flex-1 overflow-x-auto" ref={trackLaneRef}>
          <div
            className="relative flex min-h-full flex-col"
            style={{ width: `${timelineWidthPx}px` }}
          >
            {/* Time Ruler */}
            <div
              onMouseDown={handleRulerMouseDown}
              className="relative h-7 cursor-ew-resize border-b border-zinc-800 bg-[#141418]"
            >
              {rulerTicks.map((sec) => (
                <div
                  key={sec}
                  className="absolute top-0 flex h-full flex-col justify-between border-l border-zinc-800 pl-1"
                  style={{ left: `${sec * PIXELS_PER_SECOND}px` }}
                >
                  <span className="font-mono text-[10px] text-zinc-500">
                    {formatTimecode(sec, timeline.fps).slice(0, 5)}
                  </span>
                </div>
              ))}
            </div>

            {/* V1 Track Lane */}
            <div className="relative flex-1 bg-[#0b0b0e] p-2">
              <div className="relative h-20 rounded-lg border border-zinc-800/70 bg-zinc-900/40">
                {timeline.clips.map((clip) => {
                  const duration = getClipDuration(clip);
                  const leftPx = clip.startTimeSec * PIXELS_PER_SECOND;
                  const widthPx = Math.max(24, duration * PIXELS_PER_SECOND);
                  const isSelected = timeline.selectedClipId === clip.id;

                  return (
                    <div
                      key={clip.id}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        setTimeline((prev) => selectClip(prev, clip.id));
                        dragRef.current = {
                          kind: "move",
                          clipId: clip.id,
                          startX: e.clientX,
                          initialStartSec: clip.startTimeSec,
                        };
                      }}
                      style={{
                        left: `${leftPx}px`,
                        width: `${widthPx}px`,
                      }}
                      className={`group absolute top-1.5 bottom-1.5 flex cursor-grab items-center overflow-hidden rounded-md border transition-colors active:cursor-grabbing ${
                        isSelected
                          ? "border-emerald-400 bg-emerald-500/20 ring-1 ring-emerald-400/50"
                          : "border-sky-500/40 bg-sky-500/15 hover:border-sky-400/70"
                      }`}
                    >
                      {/* Left Trim Handle */}
                      <div
                        title="Drag to trim start"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setTimeline((prev) => selectClip(prev, clip.id));
                          dragRef.current = {
                            kind: "trim-start",
                            clipId: clip.id,
                            startX: e.clientX,
                            lastDeltaSec: 0,
                          };
                        }}
                        className="h-full w-2.5 shrink-0 cursor-col-resize bg-white/15 hover:bg-emerald-400/80"
                      />

                      <div className="min-w-0 flex-1 px-2">
                        <p className="truncate text-xs font-medium text-zinc-100">
                          {clip.name}
                        </p>
                        <p className="font-mono text-[10px] text-zinc-400">
                          {duration.toFixed(2)}s
                        </p>
                      </div>

                      {/* Right Trim Handle */}
                      <div
                        title="Drag to trim end"
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          setTimeline((prev) => selectClip(prev, clip.id));
                          dragRef.current = {
                            kind: "trim-end",
                            clipId: clip.id,
                            startX: e.clientX,
                            lastDeltaSec: 0,
                          };
                        }}
                        className="h-full w-2.5 shrink-0 cursor-col-resize bg-white/15 hover:bg-emerald-400/80"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Playhead Needle */}
            <div
              style={{ left: `${timeline.playheadSec * PIXELS_PER_SECOND}px` }}
              className="pointer-events-none absolute top-0 bottom-0 z-20 w-[2px] bg-red-500"
            >
              <div className="h-3 w-3 -translate-x-[5px] rounded-b-sm bg-red-500" />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
