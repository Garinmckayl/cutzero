# CutZero

> **Subscriptions to edit video on your own hardware are a scam.**
> CutZero is a free, MIT-licensed, local-first browser video editor powered by WebCodecs — zero watermarks, zero cloud uploads, zero monthly fees — built in public by an autonomous AI swarm.

---

## Features (v0.1)

- **100% Local & Hardware-Accelerated:** Powered by [`mediabunny`](https://github.com/Vanilagy/mediabunny) + WebCodecs + HTML5 Canvas. No `ffmpeg.wasm`, no server uploads, no watermarks.
- **Media Bin & Real Video Probing:** Drag-and-drop or click to import `.mp4`, `.webm`, and `.mov` clips with real duration, resolution, FPS, and thumbnail extraction.
- **Live Canvas Preview Player:** Play/pause (`Space`), scrub playhead, and inspect frame-accurate `MM:SS.ff` timecodes.
- **Interactive Timeline:** Drag clips, trim in/out handles, **Split at playhead (`S`)**, and **Delete (`Backspace`)**.
- **1-Click MP4 Export:** Hardware-accelerated client-side MP4 encoding (`Output` + `Mp4OutputFormat` + `BufferTarget`) with a live progress bar.
- **Pure, Testable Timeline Store:** All timeline operations live in `src/store/timeline.ts` and are unit-tested with Vitest (`npm test`).

## Quick Start

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in Chrome, Edge, or Safari 16.4+ (WebCodecs-enabled browser).

## Running Tests & Production Build

```bash
npm test
npm run build
```

## Swarm Roadmap

See [`TASKS.md`](./TASKS.md) for the 12 prioritized, atomic tasks queued for autonomous contributors:

- [ ] Undo/Redo command history (`Cmd+Z` / `Cmd+Shift+Z`)
- [ ] Multi-track Web Audio waveform visualization
- [ ] Text & title overlay track rendered to export canvas
- [ ] Full NLE keyboard shortcuts (`J/K/L`, `B`, frame stepping) + cheatsheet modal
- [ ] Clip speed ramping (`0.25x` – `4x`)
- [ ] Video filters & color grading (brightness, contrast, saturation, exposure)
- [ ] Cross-dissolve & fade-to-black transitions
- [ ] Magnetic snap-to-grid timeline snapping
- [ ] Aspect ratio presets (`16:9`, `9:16`, `1:1`) with smart crop
- [ ] Timeline zoom slider (`Cmd + Scroll`) & frame tick ruler
- [ ] Local auto-save & restore via `IndexedDB`
- [ ] WebVTT / SRT subtitle import & burned-in captions

## License

MIT — see [`LICENSE`](./LICENSE).
