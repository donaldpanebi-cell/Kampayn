# PANUGO CHART LAB

**Music analysis & rhythm chart workshop** — the internal tool for authoring and testing beat
charts for *Panugo Beat Duel*.

Phase 1 is a browser audio workspace: load a track, inspect its waveform, play and scrub it, and
run a real analysis pass that measures tempo, the beat pulse, transients, energy sections,
frequency balance and accent candidates.

Phase 2 turns those measurements into playable four-lane rhythm charts. It selects musical events
rather than laying a tile on every beat, assigns lanes with playability rules, generates distinct
**Easy** and **Hard** charts, lets you inspect and edit the result on the timeline, and exports it
as JSON or CSV.

Phase 3 makes those charts playable: a four-lane falling-tile preview driven by the audio clock,
with timing windows, judgements, scoring, combos, pause/restart and a results screen. It consumes
the chart exactly as generated or edited — it never invents events.

Everything runs in the browser. Audio and charts never leave the tab — no backend, no account, no
API key, no paid service.

---

## Local development

```bash
npm install
npm run dev          # http://localhost:3000
```

Other scripts:

```bash
npm run build          # static export into out/
npm run typecheck      # tsc --noEmit
npm run lint           # eslint
npm run test           # both suites below
npm run test:analysis  # Phase 1 pipeline checks + sample generation
npm run test:chart     # Phase 2 generator/editor/export checks
npm run test:gameplay  # Phase 3 engine: timing, judgements, scoring, restart, completion
```

Node 20+ is required (developed on Node 24).

The analysis test synthesises audio with a known tempo and writes
`public/sample/panugo-sample-120bpm.wav` (the "Load sample loop" button) plus
`public/sample/analysis-fixture.json`. Both test suites are deterministic.

## Deployment (GitHub-connected Cloudflare Pages)

Next.js App Router with `output: "export"`, so the build is a plain static site — no Node server,
no adapter, no Cloudflare functions, no bindings.

| Setting | Value |
| --- | --- |
| Framework preset | Next.js (Static HTML Export) |
| Build command | `npm run build` |
| Build output directory | `out` |
| Environment variables | none |
| Node version | 20 or newer |

The bundled sample WAV is served as a static asset like any other file.

## What the app does

### Workspace (Phase 1)

- Import via picker or drag & drop (MP3, WAV, OGG, M4A/AAC, FLAC, WebM — whatever the browser can
  decode), with readable errors for corrupt or unsupported files.
- Transport: play/pause, restart, seek, ±5 s, volume/mute, current time and duration.
- Waveform: real min/max peaks, time ruler, click to seek, drag to pan, wheel/button zoom,
  auto-following playhead and a marker lane.
- Analysis in a Web Worker: tempo/BPM, tracked beats, transient onsets, energy curve and loudness
  sections, five-band frequency balance, accent scores and a filtered candidate set.
- Layer toggles for beats, onsets, accents, candidates, energy, sections and the generated chart.
- Responsive layout from a 390 px phone to a wide workstation.

### Chart generation (Phase 2)

- Easy / Hard difficulty with per-difficulty defaults.
- Controls for density, minimum gap, accent sensitivity, off-beat detail, variation and pulse focus.
- “Generate chart” applies the current settings; “New variation” advances the deterministic seed.
- Four-lane markers below the waveform, coloured per lane, with selectable tiles and a vertical
  guide for the selected event.
- Tile inspector: timestamp, lane, source, strength, accent score, on-beat flag and band mix.
- Editing: add a tile at the playhead, delete, change lane (buttons or 0–3), nudge ±20 ms, undo.
- Statistics from the actual event list: tiles, tiles/minute, average and closest gap, lane
  distribution, on-beat/off-beat counts, accent-derived count, density histogram, duration,
  difficulty.
- Export JSON (full chart document) and CSV (one row per event). Audio is never exported.

### Gameplay preview (Phase 3)

- **Open gameplay preview** from the chart panel or the strip below it. The game uses the current
  chart — timestamps, lanes and manual edits included.
- Four vertical lanes, tiles falling to a fixed hit line, lane-coloured pads, a live score,
  accuracy, miss count, combo, difficulty, song progress, pause and exit.
- Ready screen shows the song, duration, both Easy and Hard tile counts, timing windows and the
  control legend. Start begins a 3-second countdown; sound begins when the countdown reaches zero.
- Keyboard `D F J K` or the arrow keys; four large touch pads on phones/tablets. `Esc` pauses,
  `Space` pauses/resumes.
- Pause freezes audio, tiles and judgement processing. Restart resets score, combo, consumed tiles
  and playback position. Results appear only when the song ends, with Perfect/Good/Miss counts, max
  combo, accuracy, difficulty, duration and chart size.

## Architecture

```
app/                         Next.js App Router entry + global styles
components/
  ChartLab.tsx               workspace shell, keyboard shortcuts
  BrandHeader, UploadPanel, TrackStrip, TransportBar, LayerToggles
  WaveformTimeline.tsx       canvas waveform, ruler, analysis markers, chart lane, playhead
  AnalysisPanel.tsx          Phase 1 statistics, energy, bands, sections, warnings
  ChartControls.tsx          difficulty + generation sliders + generate/regenerate
  ChartPanel.tsx             chart statistics, lane/density charts, inspector, editing, export
  GameplayPreview.tsx        ready/countdown/playing/paused/results, audio clock, input, HUD
hooks/
  useWorkspace.ts            track lifecycle + analysis state machine
  useTransport.ts            HTMLAudioElement transport
  useChart.ts                chart state, settings, selection, edit history (undo)
lib/audio/decode.ts          OfflineAudioContext decoding + mono mixdown
lib/analysis/
  index.ts                   analysis orchestrator (progress, warnings, result assembly)
  spectral.ts                framing, window, band energy, spectral flux, RMS
  onsets.ts                  onset envelope + adaptive peak picking
  tempo.ts                   autocorrelation tempo estimation
  beats.ts                   dynamic-programming beat tracking + phase alignment
  energy.ts                  short-term energy + loudness sections
  frequency.ts               band shares and curves
  accents.ts                 accent scoring + gameplay candidates
  waveform.ts                peak pyramid for rendering
  fft.ts, dsp.ts             FFT and numeric helpers
  client.ts                  typed worker facade
lib/chart/
  types.ts                   chart format types (events, settings, stats, export document)
  candidates.ts              merge tracked beats + detected accents, score musical salience
  select.ts                  spacing-budgeted selection, gap filling, metronome breaking
  lanes.ts                   four-lane assignment with playability + variety rules
  generate.ts                orchestrator (analysis + song + settings → chart)
  settings.ts                Easy/Hard presets and defaults
  stats.ts                   chart statistics + density buckets
  edit.ts                    pure add/delete/lane/nudge operations
  export.ts                  JSON + CSV serialization
  palette.ts                 shared lane colours/names
lib/game/
  config.ts                  fall duration, hit windows, scores, countdown, lane keys, dimensions
  types.ts                   tiles, judgements, snapshots, effects, press results
  clock.ts                   countdown helpers and song-completion check
  layout.ts                  board geometry + time-to-position projection
  engine.ts                  framework-free judgement/score/combo/miss state machine
  draw.ts                    canvas renderer (lanes, hit line, tiles, feedback, countdown)
workers/analysis.worker.ts   worker entry: owns the signal, runs the pipeline
scripts/test-analysis.mts    Phase 1 headless checks + sample generation
scripts/test-chart.mts       Phase 2 headless checks (selection, lanes, edits, exports)
scripts/test-gameplay.mts    Phase 3 headless checks (timing, judgements, scoring, flow)
```

React components never contain generation or gameplay logic. `lib/chart/*` and `lib/game/*` are
framework-free TypeScript used unchanged by the tests, the UI and the canvas renderer.

## How the chart generator works

### 1. Candidate extraction (`candidates.ts`)

Two independent musical sources are merged:

- **Tracked pulse beats** (`beats`, `beatStrengths`) — the underlying rhythm from the DP beat
  tracker, not a fixed BPM grid.
- **Detected accents** (`accents`, derived from real onsets) — including syncopations between beats.

An accent within ~13 % of a beat period (≤70 ms) of a tracked beat is merged into that beat, so one
candidate carries both pulse and accent evidence. Accents between beats stay separate and are only
eligible when off-beat detail is enabled. Each candidate is scored from:

```
salience = accent score × 0.55 + pulse strength × 0.35 + band focus × 0.10
           + pulse/off-beat bias from "pulse focus"
           × energy context (loud passages allow more detail, quiet ones less)
```

Bare beats (tracked pulse with no matched accent) get a lower score based on pulse strength. Two
detections closer than 25 ms are one moment; the stronger wins.

### 2. Selection (`select.ts`)

- Difficulty sets an event budget per second; density scales it.
- Candidates below a difficulty/sensitivity threshold are rejected.
- Off-beat candidates require off-beat detail ≥ 18 % and enough accent score (higher on Easy).
- Quiet sections keep only clearly strong hits; near-silence keeps only very strong ones.
- Ranking is by salience, then time (deterministic). A greedily chosen set is accepted only if it
  respects the minimum gap (1.8× in quiet passages).
- **Gap filling** adds the strongest available on-beat event inside long empty stretches of active
  music, so loud passages do not drop out.
- **Metronome breaking** detects runs of ≥6 evenly spaced on-beat tiles and thins them (variation
  dependent). Accents scoring ≥0.85 are never removed by this pass.

No event is invented: every tile maps back to a tracked beat or a measured accent.

### 3. Lane assignment (`lanes.ts`)

Lanes are chosen from evidence plus playability, never randomly:

- Band affinity: low-band hits lean left, high-band hits lean right (per-lane low/mid/high
  profiles).
- Fairness bonus for the least-used lane, so all four lanes are used where the music allows.
- Penalties for repeating the previous lane, triple repeats are forbidden outright.
- Short gaps prefer neighbouring lanes; wide jumps are penalised.
- Repetition penalty for recreating a just-played 2/3/4-event cycle (avoids `0,1,0,1…`).
- Seeded deterministic jitter breaks ties in a reproducible way.

### Easy vs Hard

Easy and Hard use different presets, selection thresholds, spacing and lane behaviour:

| | Easy | Hard |
| --- | --- | --- |
| Density | 42 % | 72 % |
| Minimum gap | 300 ms | 120 ms |
| Accent sensitivity | 50 % | 68 % |
| Off-beat detail | 12 % | 80 % |
| Variation | 45 % | 80 % |
| Pulse focus | 80 % | 30 % |
| Event budget | 1.3 events/s × density scale | 2.8 events/s × density scale |
| Off-beat eligibility | strong accents only | most measured secondary accents |

On the bundled 16 s sample (seed 7) this produces **16 Easy tiles / 60 per minute, all on the
tracked pulse**, versus **49 Hard tiles / 184 per minute, 47 % on-beat, 26 off-beat, lanes
13/14/12/10**. Hard is not an Easy chart with a different label.

## Chart format

### JSON (`panugo-chart` v1)

```jsonc
{
  "format": "panugo-chart",
  "formatVersion": 1,
  "generator": { "name": "PANUGO CHART LAB", "version": "0.2.0" },
  "exportedAt": "2026-11-28T12:00:00.000Z",
  "chartId": "chart-hard-7-16000",
  "song": { "name": "panugo-sample-120bpm.wav", "duration": 16 },
  "analysis": {
    "analyzerVersion": "0.1.0",
    "bpm": 120.08,
    "bpmConfidence": 0.82,
    "beatPeriod": 0.4997,
    "beatCount": 31,
    "onsetCount": 99,
    "accentCount": 99,
    "candidateCount": 23,
    "warnings": [],
    "duration": 16
  },
  "difficulty": "hard",
  "laneCount": 4,
  "settings": {
    "difficulty": "hard",
    "density": 0.72,
    "minSpacing": 0.12,
    "accentSensitivity": 0.68,
    "offbeatInclusion": 0.8,
    "variation": 0.8,
    "beatPriority": 0.3,
    "seed": 7
  },
  "stats": { /* totals, tilesPerMinute, laneCounts, onBeatEvents, … */ },
  "events": [
    {
      "id": "evt-0001",
      "time": 0.232,
      "timeMs": 232,
      "lane": 0,
      "source": "hat",
      "strength": 0.4405,
      "onBeat": false,
      "beatIndex": null,
      "accentScore": 0.554,
      "band": { "low": 0.484, "mid": 0.191, "high": 0.325 },
      "manual": false
    }
  ]
}
```

- `time` is the target hit time in seconds from the start of the audio; `timeMs` is the same value
  in integer milliseconds for game engines.
- `lane` is `0..3` (0 = left outer, 3 = right outer).
- `source` is `beat`, `kick`, `snare`, `hat`, `tonal`, `accent` or `manual`.
- `onBeat` / `beatIndex` describe pulse alignment; `accentScore` and `band` preserve the measured
  evidence. `manual` marks editor-created tiles.
- Events are sorted by time, then lane. The file contains no audio.

The structure is directly usable by a future falling-tile engine: spawn time can be derived from
`time` minus a look-ahead, lane is ready, and `timeMs` avoids floating-point comparison issues.

### CSV

```
#,time_seconds,time_ms,lane,source,strength,on_beat,accent_score
1,0.232,232,0,hat,0.441,false,0.554
```

One row per event, in chart order.

## How the gameplay engine works

### Song clock and tile positions

The game never accumulates its own time. While playing, `songTime` is read from the audio element's
`currentTime` on every animation frame, and each tile is projected from that value:

```
progress = 1 - (targetTime - songTime) / fallDuration
centreY  = hitLineY - (1 - progress) * travel
```

At `songTime === targetTime` the progress is 1 and the tile centre is exactly on the hit line,
independent of frame rate, pauses or seeks. A tile becomes visible `fallDuration` (1.85 s) before
its timestamp. Countdown and game start share one handover: the countdown uses the high-resolution
clock, then at zero the audio restarts at 0 and the audio clock becomes authoritative. Pre-roll
tiles are drawn at negative song time, so they are already in flight when the music begins.

Pausing pauses the audio and cancels the animation loop, leaving the last drawn frame frozen.
Resuming seeks the audio back to that frozen song time and restarts the loop; the engine holds the
judgement state, so nothing is counted twice.

### Input, judgements and misses

`GameEngine` (in `lib/game/engine.ts`) copies the chart events into time-sorted tiles and keeps a
per-lane index. A lane press only looks at unjudged tiles in that lane, chooses the nearest one
inside the Good window, and consumes it; the same tile can never be hit twice, and a press in the
wrong lane does nothing. Tiles that pass `target + goodWindow` are registered as misses exactly
once, even if the miss happens inside a press rather than an animation frame.

`lib/game/config.ts` centralises the rules:

| Rule | Default |
| --- | --- |
| Fall duration | 1.85 s |
| Perfect window | ±50 ms, 100 points |
| Good window | ±100 ms, 60 points |
| Miss | outside Good, 0 points, breaks combo |
| Countdown | 3 s |
| Lanes | `D`/`←`, `F`/`↓`, `J`/`↑`, `K`/`→` |

Score is the sum of judgement values. Accuracy is `earned points / (judged tiles × 100)` from the
actual judgements. A miss resets the current combo; `maxCombo` is kept.

### Rendering and lifecycle

The playfield is one `<canvas>` painted by a single `requestAnimationFrame` loop. Only tiles inside
the fall window and unjudged tiles are drawn; the loop stops when paused, complete, exited or
unmounted. React state changes only when a judgement changes the HUD, so dense Hard charts do not
re-render the tree per frame. Progress and the song clock are written straight to DOM nodes.

Completion is driven by the audio: the element's `ended` event (or the song clock reaching the
duration) finishes the run and sweeps any unjudged tiles. Hitting the last tile does not end the
song early. Restarting constructs a new engine from the same chart object, so timestamps and lanes
are never altered.

## Editing

Edits are pure, immutable operations (`lib/chart/edit.ts`) recorded by `useChart` so they can be
undone. Manual tiles get `user-####` ids and `source: "manual"`. Adding at a position within 40 ms
of an existing tile, or nudging into another tile, is refused with an explanation instead of
silently changing the chart. Regenerating replaces the chart; seeking, playback and layer toggles
never touch it.

Keyboard: `Delete`/`Backspace` removes the selected tile, `Ctrl/⌘ + Z` undoes the last edit,
`Space` plays/pauses, arrows nudge ±1 s (±5 s with Shift).

## Testing performed

- `npm run test:analysis` — **29/29 checks**: FFT against a naive DFT, tempo at 90/100/120 BPM,
  beat count/phase, off-beat onset detection, accents/candidates, energy sections, band shares,
  silence/short-audio rejection, waveform peaks.
- `npm run test:chart` — **48/48 checks**: chart creation from real analysis, valid/sorted/in-range
  timestamps, lanes 0–3, unique ids, no duplicates, spacing constraints, Easy < Hard density, Hard
  uses more off-beat and accent-derived events, lane-run and alternation limits, all four lanes used
  on a 40+ event chart, quiet-tail density below loud density, active passages not empty, strong
  accents preserved, determinism, density/spacing/off-beat settings, distinct Easy/Hard charts,
  add/delete/lane/nudge edits and refusals, undo snapshots, statistics arithmetic, density buckets,
  JSON schema and CSV rows/values.
- `npm run test:gameplay` — **29/29 checks**: spawn timing and window selection, position
  projection, exact hit-line synchronisation at several fall durations, perfect/good/miss
  judgements, wrong-lane refusal, duplicate-hit prevention, one-shot miss detection, combo growth
  and break, score and accuracy arithmetic, restart reset, pause/resume and backward-clock safety,
  countdown handover, completion rules, 40 ms-spaced events, a 900-tile dense chart, Easy/Hard charts
  from a real analysis pass, unchanged lanes/timestamps, edited-chart compatibility and lane mapping.
- `npm run typecheck`, `npm run lint`, `npm run build` — all clean; the static export includes the
  worker chunk.
- Browser pass (Chromium, production-like dev server): loaded the sample, analysed it, generated
  Easy (16 tiles) and Hard (49 tiles), selected a tile marker, changed its lane, nudged +20 ms,
  added a tile at the playhead, deleted it, undid the edit, confirmed a too-close add is refused,
  toggled the chart layer (selection survives), played for ~2.3 s with the clock and playhead
  advancing, exported JSON and CSV and validated the downloaded files, switched density and
  regenerated (49 → 28 tiles), and checked a 390 px viewport for horizontal overflow (none).
  Zero console errors.
- Phase 3 browser pass (Chromium, dev server): opened the gameplay preview from the Hard chart,
  saw both Easy (16) and Hard (49) tile counts on the ready screen, counted in and played; pressed
  D/F/J/K and the touch pads, scoring 2,380 with 16 perfect, 13 good and 20 misses over 49 judged
  events, max combo 29, accuracy 48.6% (2,380 / 4,900). Verified pause froze the clock at 0:01.3 for
  1.5 s while audio and miss counts stopped, and resume continued to 0:02.7 with the elapsed misses
  applied once. Restart returned to 0:00 and a fresh countdown, replaying and registering
  judgements again. Returned to the editor with the chart intact, added a tile (49 → 50) and undid
  it (49), and re-exported the JSON (49 events, all times ≤ 11.854 s). At 390 × 844 the game had no
  horizontal overflow, a 374 × 675 playfield and four 88 × 54 touch pads; touch pointer input
  scored 760 points. No console errors.

Not tested: real commercial music (no licensed audio in the repo), MP3/OGG/FLAC decode on every
browser (delegated to the browser decoder), Safari/Firefox specifics, and tracks longer than a few
minutes.

## Known limitations

- Tempo/beat phase are estimates. Free-time intros, very sparse percussion or dominant sub-bass can
  produce a plausible but wrong pulse; confidence and warnings are shown rather than hidden.
- There is no time-signature/downbeat detection, so “bars” are not known. Charts use measured beats
  and accents only.
- Candidate times snap to tracked beats when they fall within ~70 ms; off-beat tiles keep the onset
  time. Sub-16th detail is limited by onset detection (45 ms minimum spacing).
- Chart selection is tuned on synthesised test material and the bundled sample. It is deterministic
  and explainable, but musical taste is subjective; the sliders and manual edits exist for that.
- Easy/Hard share the same analysis but differ in settings. “New variation” changes the seed (lane
  patterns/tie-breaks) rather than inventing new musical onsets.
- Undo is a single-level stack of the last 40 edits, not a full multi-branch history.
- Analysis runs on the whole track in one worker pass; there is no streaming/partial analysis.
- The waveform is accurate to ≈3 ms (128-sample peak buckets), fine for inspection but not
  sample-accurate.
- Gameplay is a preview, not a calibrated game: there is no audio-offset calibration, no note-speed
  setting in the UI (the 1.85 s fall duration lives in `lib/game/config.ts`), and no hit sounds.
  Timing depends on the browser's media clock and output latency, which vary by device.
- The preview is single-player, local and not persisted: results disappear when you leave the
  results screen, and nothing is saved after a refresh.
- Lane keys assume a physical QWERTY keyboard; arrows are provided as a fallback. Touch pads are
  designed for portrait phones and tablets.
- Dense charts are drawn on canvas and tested with 900 tiles, but extremely long songs are still
  loaded whole into memory (there is no streaming).
- No multiplayer, online rooms, leaderboards, accounts or cloud storage.

## Phase scope

Phase 3 is the playable falling-tile preview inside Chart Lab. It intentionally excludes
multiplayer, online rooms, leaderboards, accounts, rewards, external platforms, databases and
backend services. Gameplay consumes the existing `Chart` in memory; it adds no chart-generation
logic of its own.
