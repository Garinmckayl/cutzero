# CutZero — 12 Atomic Swarm Tasks (Ordered by Priority)

Every task below is self-contained, targets explicit files in `src/`, and **must keep `npm test` and `npm run build` passing**.

---

### 1. Undo/Redo Command History Stack (`Cmd+Z` / `Cmd+Shift+Z`)
- **Target files:** `src/store/history.ts`, `src/store/history.test.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Implement a pure immutable history wrapper (`createHistory`, `pushHistory`, `undoHistory`, `redoHistory`, capped at 50 snapshots) around `TimelineState`. Wire Undo/Redo buttons in the toolbar and `Cmd/Ctrl+Z` / `Cmd/Ctrl+Shift+Z` shortcuts.
- **Verification:** Add unit tests in `src/store/history.test.ts` covering push, undo, redo, branch clearing, and cap enforcement. `npm test` must pass.

### 2. Multi-Track Audio Waveform Visualization (Web Audio API)
- **Target files:** `src/lib/waveform.ts`, `src/lib/waveform.test.ts`, `src/store/timeline.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Extract normalized amplitude peaks (`Float32Array` or `number[]`) from imported video audio tracks using `AudioContext.decodeAudioData` with a pure peak-downsampling helper (`downsamplePeaks`). Render clean SVG/canvas waveform bars inside each timeline clip block.
- **Verification:** Add unit tests in `src/lib/waveform.test.ts` testing `downsamplePeaks` edge cases (empty buffer, silence, clipping). `npm test` must pass.

### 3. Text & Title Overlay Track Rendered to Preview and Export Canvas
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add `TextOverlay` items (`id`, `text`, `startTimeSec`, `durationSec`, `x`, `y`, `fontSize`, `color`, `fontFamily`) and pure CRUD reducers in `src/store/timeline.ts`. Render active text overlays on both the live preview canvas and the WebCodecs MP4 export canvas, plus an inspector panel to add/edit titles.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` for adding, updating, deleting, and querying active overlays at time `t`. `npm test` must pass.

### 4. Pro NLE Keyboard Shortcuts (`Space`, `J/K/L`, `B`, `Left/Right`) + Cheatsheet Modal
- **Target files:** `src/lib/shortcuts.ts`, `src/lib/shortcuts.test.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Implement pure key-command mapping and J/K/L shuttle state (`-2x`, `-1x`, `0`, `1x`, `2x`), `B` blade/split, and `ArrowLeft`/`ArrowRight` single-frame stepping (`±1/fps`). Add a `?` shortcut cheatsheet modal in the studio header.
- **Verification:** Add unit tests in `src/lib/shortcuts.test.ts` verifying shuttle speed transitions and frame step calculations. `npm test` must pass.

### 5. Clip Speed Ramping / Playback Rate Control (`0.25x` to `4x`)
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add `playbackRate` (clamped `0.25`–`4.0`, default `1.0`) to `TimelineClip`, update `getClipDuration()` and `getActiveClipAtTime()` to account for speed, and add a speed slider/selector in the clip inspector that updates both live preview and MP4 export.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` verifying duration recalculation, splitting a sped-up clip, and source timestamp mapping. `npm test` must pass.

### 6. Video Filters & Color Grading Controls (Preview + Export)
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add per-clip `ColorGrade` (`brightness`, `contrast`, `saturation`, `exposure`) with a pure `buildCanvasFilterString(grade)` helper. Apply `ctx.filter` on both the live preview canvas and WebCodecs MP4 export, with resettable sliders in the inspector.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` validating default/custom filter strings and clamping. `npm test` must pass.

### 7. Smooth Cross-Dissolve & Fade-to-Black Transitions
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add optional `fadeInSec` / `fadeOutSec` and `transition` (`none | fade-black | cross-dissolve`) properties to `TimelineClip` with a pure `computeClipOpacity(clip, timeSec)` helper. Composite alpha fades on both preview and MP4 export canvases.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` for fade-in/out opacity curves at start, midpoint, and end. `npm test` must pass.

### 8. Magnetic Snap-to-Grid & Clip Edge Snapping
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add a pure `snapTime(candidateSec, snapTargets, thresholdSec)` helper in `src/store/timeline.ts` that snaps clip drags and trims to the playhead, adjacent clip edges, and 1-second grid ticks, with a Magnet toggle button in the timeline toolbar.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` covering snap within threshold, no-snap outside threshold, and closest target selection. `npm test` must pass.

### 9. Aspect Ratio Presets (`16:9`, `9:16`, `1:1`) with Smart Crop Framing
- **Target files:** `src/store/timeline.ts`, `src/store/timeline.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Add aspect ratio preset selector (`16:9` 1920×1080, `9:16` 1080×1920, `1:1` 1080×1080) and fit mode (`contain | cover`) with a pure `computeDrawRect()` helper used by both preview and MP4 export.
- **Verification:** Add unit tests in `src/store/timeline.test.ts` verifying preset dimensions (even-aligned) and cover/contain draw rectangles. `npm test` must pass.

### 10. Timeline Zoom Slider (`Cmd + Scroll`) & Frame-Accurate Ruler
- **Target files:** `src/lib/ruler.ts`, `src/lib/ruler.test.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Replace fixed `PIXELS_PER_SECOND` with dynamic zoom (`16`–`240` px/s), add a zoom slider + `Cmd/Ctrl + Wheel` handler, and implement a pure `generateRulerTicks(durationSec, pxPerSec, fps)` helper rendering major second labels and minor frame sub-ticks.
- **Verification:** Add unit tests in `src/lib/ruler.test.ts` verifying tick density across low and high zoom levels. `npm test` must pass.

### 11. Local Project Auto-Save & Restore via `IndexedDB`
- **Target files:** `src/lib/persistence.ts`, `src/lib/persistence.test.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Serialize timeline state + imported `File`/`Blob` handles to `IndexedDB` (`cutzero-studio` DB) with debounced auto-save and automatic hydration on page reload, plus a "New Project / Clear" button. Include a pure `serializeTimeline()` / `deserializeTimeline()` pair.
- **Verification:** Add unit tests in `src/lib/persistence.test.ts` verifying round-trip serialization and schema version safety. `npm test` must pass.

### 12. Automated WebVTT / SRT Subtitle Import & Burned-In Captions
- **Target files:** `src/lib/subtitles.ts`, `src/lib/subtitles.test.ts`, `src/lib/media-engine.ts`, `src/components/editor/CutZeroStudio.tsx`
- **Scope:** Implement a pure `.srt` and `.vtt` parser (`parseSubtitles`) returning timed `SubtitleCue[]` and `getActiveSubtitle(cues, timeSec)`. Allow importing subtitle files in the Media Bin and render crisp burned-in captions on both preview and MP4 export canvases.
- **Verification:** Add unit tests in `src/lib/subtitles.test.ts` covering SRT comma timestamps, WebVTT headers, multi-line cues, and active cue lookup. `npm test` must pass.
