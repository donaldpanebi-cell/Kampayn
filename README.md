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

Phase 4 turns that preview into a rhythm game: a tall, immersive playfield with long tiles, direct
tile tapping (no lane pads or key labels), graded early hits, sustained hold notes and an Easy chart
that keeps the pulse instead of thinning it into a slow demonstration.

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
npm run test:gameplay  # Phase 4 rhythm gameplay: input, timing grades, holds, pacing, geometry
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

### Rhythm gameplay (Phase 4)

- **Open gameplay preview** from the chart panel or the strip below it. The game uses the current
  chart — timestamps, lanes and manual edits included.
- Four tall lanes with thin separators, the hit line at ~66% of the playfield and long bar tiles
  (about 29% of the approach area). The board is capped at 520 px and centred on desktop.
- **Tap the tiles themselves.** Touch or click anywhere inside a falling tile, with a few pixels of
  slop around its edges; there are no lane pads and no key letters on screen. A tap is judged by
  the tile's timestamp and the audio clock.
- **Multi-touch is first class.** Every contact is tracked by its own `pointerId` in a
  framework-free registry, so two or three fingers can resolve different tiles in the same frame;
  each pointer resolves at most one tile and a repeated `pointerdown` from a finger that is already
  pressing is ignored. A pointerup, pointercancel, lost capture, window-level release, tab blur or
  session reset all end the contact exactly once (holds included), so no finger can leave a press
  or a hold stranded.
- **Tap a tile while it is visible, not only on the line.** After the graded windows close a tile is
  still playable (graded Late, 22 points) until its whole body has left the bottom of the playfield;
  only then is it a miss, and only once.
- **Hold tiles** are visibly longer. On activation the body switches to its held state: the part
  already held dims, the part still to come stays lit, and a bright front band with a small knob
  travels up the body as the hold's progress drains, so the remaining hold is readable at a glance.
  Holding to the end flashes the lane and pays the bonus; letting go early collapses the tile into
  an amber break flash with a `HOLD BROKEN` caption and keeps only the partial reward.
- Ready screen shows the song, duration, Easy/Hard tile and hold counts, the timing grades and a
  three-line “how to play”. Start begins a 3-second countdown; sound starts at zero.
- HUD keeps only the essentials: exit, song, difficulty, score, accuracy, misses, pause, restart.
  Combo and all judgements are drawn in the playfield.
- Pause freezes audio, tiles, judgements and hold progress (an active hold resumes exactly where
  it was). Restart resets score, combo, holds and playback position. Results appear only when the
  song ends, with Perfect/Good/Early/Late/Miss counts, max combo, holds completed, accuracy,
  difficulty, duration and chart size.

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
  config.ts                  fall duration, timing grades, scores, hold rules, dimensions, lane keys
  types.ts                   tiles, judgements, snapshots, effects, press and hold results
  clock.ts                   countdown helpers and song-completion check
  layout.ts                  board geometry, tile lengths + time-to-position projection
  engine.ts                  framework-free judgement/score/combo/miss/hold state machine
  holds.ts                   deterministic hold-note transformation of chart events
  hit.ts                     direct tile hit testing against the drawn geometry
  draw.ts                    canvas renderer (lanes, hit line, long tiles, holds, feedback)
workers/analysis.worker.ts   worker entry: owns the signal, runs the pipeline
scripts/test-analysis.mts    Phase 1 headless checks + sample generation
scripts/test-chart.mts       Phase 2 headless checks (selection, lanes, edits, exports)
scripts/test-gameplay.mts    Phase 4 headless checks (input, grades, holds, pacing, geometry)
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
| Density | 52 % | 72 % |
| Minimum gap | 220 ms | 120 ms |
| Accent sensitivity | 66 % | 68 % |
| Off-beat detail | 30 % | 80 % |
| Variation | 50 % | 80 % |
| Pulse focus | 72 % | 30 % |
| Event budget | 2.0 events/s × density scale | 2.8 events/s × density scale |
| Beat layer | kept intact (no metronome thinning) | long runs thinned |
| Off-beat eligibility | clear accents only (≥ 0.62) | most measured secondary accents |

Phase 4 re-tuned Easy only. On the test groove used by `test:gameplay`, Easy went from **37 to 61
tiles** (122 tiles/min, one tile every 0.48 s) while Hard is **byte-identical to Phase 3 at 104
tiles** (208 tiles/min, 45 off-beat tiles) — Easy keeps the pulse and adds a few clear syncopations
instead of thinning its own beat layer into a slow demonstration. Hard's selection rules, spacing
and lane behaviour were not touched.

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
bottomY  = progress * fieldHeight        // the leading edge of the tile
```

At `songTime === targetTime` the leading edge is exactly on the hit line, independent of frame rate,
pauses or seeks. The hit line sits at `hitLineRatio` (0.66) of the playfield, so there is a long
approach above it and room for hit effects below. A tile becomes visible `fallDuration` (1.85 s)
before its timestamp. Countdown and game start share one handover: the countdown uses the
high-resolution clock, then at zero the audio restarts at 0 and the audio clock becomes
authoritative. Pre-roll tiles are drawn at negative song time, so they are already in flight when
the music begins.

Normal tiles are long bars — `normalTileRatio` (26%) of the approach height — but their *length is
presentation only*: every tile is judged from its timestamp. Hold tiles are drawn as
`duration × pixels-per-second`, so their body shows how much longer the player must keep contact.

Pausing pauses the audio and cancels the animation loop, leaving the last drawn frame frozen.
Resuming seeks the audio back to that frozen song time and restarts the loop; the engine holds the
judgement and hold state, so nothing is counted twice.

### Direct tile input

There are no lane pads and no key letters. `lib/game/hit.ts` converts a pointer position into board
space, projects each visible tile with the same geometry the renderer uses, and returns the tile
under the finger. When tiles overlap, the one closest to its target time wins. One pointer down
resolves at most one tile, a resolved tile leaves the candidate list immediately, and each pointer
id can only open one hold at a time. `touch-action: none`, pointer capture and a prevented context
menu keep the canvas from scrolling, zooming or double-firing during play. Keyboard lane input
still exists as an invisible desktop fallback; it is never shown as the control scheme.

### Timing grades, holds and scoring

`lib/game/config.ts` centralises every rule:

| Rule | Default |
| --- | --- |
| Fall duration | 1.85 s |
| Perfect | ±50 ms → 100 points |
| Good | ±100 ms → 60 points |
| Early | 100–260 ms early → 30 points |
| Late | more than 100 ms late while the tile is visible → 22 points |
| Outside the window | more than 260 ms early, or the tile has left the field: no hit |
| Miss | only once the whole tile has passed the bottom edge → 0 points, breaks combo |
| Hold duration | 0.7 / 1.0 / 1.4 s, 1.0 s most common |
| Hold bonus | 100 points, scaled by completion |
| Countdown | 3 s |

Early hits are allowed as soon as the tile is visible in the field, so a tile can be tapped before
it reaches the line — but a tap far from the timestamp is graded *Early* and worth much less than a
Perfect one.

Late is where the game differs from a phase-locked rhythm game: passing the hit line and even the
100–160 ms graded window never ends a tile's life. The engine asks the board geometry when the
whole body (leading edge plus its own length) will be past the bottom edge
(`tileExitSeconds`), keeps the tile hittable until then, and only registers the miss at that
moment — exactly when the renderer stops drawing it. On the default phone board that is roughly
1.5 s of extra visible time per tile. The engine and the renderer share the same `setExitDelay`
value, so the rule and what is on screen always agree; a miss still resolves once and never
repeats.

**Hold notes** are a deliberate chart transformation, not detected sustain: `lib/game/holds.ts`
extends a seeded ~7% of suitable events (on the pulse, with real strength, clear of any other tile
in the same lane for the whole hold, at least 2.4 s from the previous hold). The underlying event
timestamp is never changed. The press is graded like a normal tile; the hold then resolves from song
time. Holding to the end awards the press grade plus the full bonus. Releasing between 35% and 92%
keeps the press grade but scales the bonus and lowers accuracy; releasing below 35% counts as a
miss, breaks the combo and gives a small consolation score. Holds resolve exactly once.

Score is the sum of awarded points. Accuracy is `earned / possible` over the tiles judged so far,
with a hold worth `perfect + bonus`; that keeps partial holds from inflating or deflating the
percentage. A miss resets the current combo; `maxCombo` is kept.

### Rendering and lifecycle

The playfield is one `<canvas>` painted by a single `requestAnimationFrame` loop. The background,
lane beds and separators are painted once into an offscreen layer and blitted per frame; tiles,
the hit line and effects are the only per-frame work. Tiles use a translucent outline instead of a
blurred shadow, and the hit line uses two thin bars instead of a shadow, which keeps the loop cheap
on phone-class CPUs without losing the glow. The draw range covers the full visible-late window, so
a held tile stays on screen for the whole hold. The loop stops when paused, complete, exited or
unmounted, and is recreated only by a phase change. React state changes only when a judgement
changes the HUD, so dense Hard charts do not re-render the tree per frame. Progress and the song
clock are written straight to DOM nodes (the clock is skipped when the tenth of a second has not
changed). Effects are timestamped entries in a ref, culled once older than the longest effect
lifetime, and drawn as an expanding ring, a short light column and a single judgement caption below
the line — never large text over upcoming tiles.

Completion is driven by the audio: the element's `ended` event (or the song clock reaching the
duration) finishes the run and sweeps any unjudged tiles and unfinished holds. Hitting the last tile
does not end the song early. Restarting constructs a new engine from the same chart object, so
timestamps and lanes are never altered.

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
- `npm run test:gameplay` — **75/75 checks**: hit-line placement and tile proportions at
  360/390/430 px and desktop, hold-length scaling, spawn/visibility, exact hit-line sync at several
  fall speeds, the timing grade model, direct tile hit testing (anywhere in the body, edge
  tolerance, empty space, wrong lane, other tile not under the finger, overlapping bodies,
  duplicates, rapid multi-lane presses), perfect/good/early/late scoring, refusal outside the
  window, score/combo/accuracy arithmetic, the visible-tile miss rule (not a miss past the graded
  window, not a miss while partly below the field, exactly one miss only when the full body has
  left, late presses still score, no press after it has gone), hold initiation, zero-to-full
  progress from song time, the progress-front geometry, single resolution, early release, dropped
  hold, pause/resume without drift, restart, hold-generation constraints, Easy/Hard pacing
  (Easy 61 vs Hard 104 on the test groove, Hard identical to Phase 3), 1200 frames plus 400 hit
  tests over a 900-tile chart, edited-chart compatibility and the keyboard fallback, plus the
  input-hardening pass: two and three simultaneous presses in different lanes scoring
  independently at the same timestamp, mixed grades in one frame, a 240 ms same-lane pair where the
  first hit never blocks the second, three rapid same-lane taps, and the pointer registry (one
  press per pointer, duplicate `pointerdown` ignored, idempotent release, reuse after release,
  session sweep).
- `npm run typecheck`, `npm run lint`, `npm run build` — all clean; the static export includes the
  worker chunk.
- Browser pass (Chromium, production-like dev server): loaded the sample, analysed it, generated
  Easy (16 tiles) and Hard (49 tiles), selected a tile marker, changed its lane, nudged +20 ms,
  added a tile at the playhead, deleted it, undid the edit, confirmed a too-close add is refused,
  toggled the chart layer (selection survives), played for ~2.3 s with the clock and playhead
  advancing, exported JSON and CSV and validated the downloaded files, switched density and
  regenerated (49 → 28 tiles), and checked a 390 px viewport for horizontal overflow (none).
  Zero console errors.
- Phase 4 browser pass (Chromium, dev server, 1280×900): loaded the sample, analysed it
  (120.1 BPM, 31 beats, 23 candidates), generated the Hard chart (49 tiles, 183.8/min — unchanged
  from Phase 3) and opened the playfield. The ready screen reported 49 tiles and 2 holds with no
  lane pads and no key letters. Direct tile clicks plus one real press-and-hold scored 1,466 points
  (1 perfect, 20 good, 3 late, 25 misses, max combo 10×, holds 1/2), with hit rings, lane glows,
  judgement captions and miss flashes visible. A dedicated hold run scored 200 points for one
  completed hold (perfect press + full bonus) while the body and progress rail visibly drained.
  Pause froze the clock at 0:02.0 for 1.2 s and Resume continued to 0:03.6; reaching the end of the
  track produced the results screen with 49/49 judged. At 360×800, 390×844 and 430×932 there was no
  horizontal overflow and no page scrolling, with 90/98/108 px lanes, 76×139 / 82×147 / 90×169 px
  tiles, the hit line at 66% and a 47–72 px HUD. No console errors.
- Phase 4.1 browser pass (Chromium, dev server, 1024×768 and 390×844): a fixed-position tap loop at
  the hit line on the Hard chart ended with 3 perfect, **4 late**, 0 early and 42 misses over 49
  judged — late presses on tiles past the line now register. Pressing the real hold at 4.991 s
  (lane 0) left the score at 0 for the whole hold, then jumped to 200 (perfect press + full bonus)
  when the 1.0 s hold ended; the canvas showed the body switching to its held state, the consumed
  part dimming below the line and the lit remainder shrinking with the moving front band. A hold
  grabbed 0.3 s late and released at 15% resolved as one miss with 25 consolation points, and a
  hold released at 50% produced the amber break flash. Pause froze an active hold at 0:05.2 with
  the score still 0 and Resume continued it. Frame timing under 6× CPU throttling at 390×844:
  **16.75 ms average, p95 16.8 ms, 0.5% of frames over 25 ms**, against **37.6 ms average, p95
  50 ms, 97.9% over 25 ms** for the same scene on the Phase 4 build (94 vs 209 frames in the same
  3.5 s   window). No console errors.
- Phase 4.2 browser pass (Chromium, CDP multi-touch with `Input.dispatchTouchEvent`): three
  simultaneous touch points on three lanes scored **144 points = perfect 100 + late 22 + late 22**
  with the score unchanged after release (no duplicate scoring), and two simultaneous points scored
  `122 = perfect + late`. A full 0.7 s hold pressed with a touch resolved once to **122** (late
  press 22 + full bonus 100); releasing one at ~50% resolved once to **57** (22 + a scaled 35
  bonus). Pausing mid-hold left the score at 0 with progress frozen; lifting the finger while
  paused resolved it once at the frozen time (80) and resuming continued from there. A
  `touchCancel` mid-hold resolved that hold once, and the very next touch scored (+30), so no
  pointer or hold stuck. Mouse click and the D key still scored after touch emulation was disabled,
  and the 390×844 layout was unchanged (390×799 canvas, 98 px lanes, hit line at 66%, 43 px HUD, no
  overflow). No console errors.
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
browser (delegated to the browser decoder), Safari/Firefox specifics, tracks longer than a few
minutes, and physical multi-touch on a real phone — simultaneous pointers were verified with CDP's
touch emulation (`Input.dispatchTouchEvent`, two and three points at once) plus unit tests on the
pointer registry, so finger latency, palm rejection and real digitiser quirks are reasoned from
`touch-action`/Pointer Events handling rather than measured on hardware. Note also that the bundled
sample chart has no two tiles at the same timestamp (minimum same-lane gap 383 ms, no cross-lane
chord), so browser multi-touch was exercised on three different visible tiles at once rather than a
musical chord; chords are covered by the engine tests.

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
- Gameplay is still not calibrated: there is no audio-offset setting, no note-speed control in the
  UI (fall duration, hit-line position and tile proportions live in `lib/game/config.ts`) and no hit
  sounds. Timing depends on the browser's media clock and output latency, which vary by device.
- Hold notes are a **chart transformation, not detected sustain**. Phase 1 measures onsets, so the
  hold length is chosen from a seeded, conservative share of strong on-beat events; it is not the
  real length of the instrument's note.
- Holds auto-complete at their end while the finger is still down; there is no extra release-window
  bonus. Releasing during a pause resolves the hold at the frozen song time. A hold grabbed very
  late (under 25% of its length left) is refused rather than started, so the score cannot be farmed
  from a hold that is already over.
- The visible-late window is generous by design (about 1.5 s on a phone board), and every hit in it
  grades the same Late 22 points. It is not a per-millisecond lateness curve; a later refinement
  could scale late points with the distance travelled.
- Direct input is tuned for a single finger per note. Multi-touch works (each pointer can hold its
  own tile) but there is no dedicated chord/hand-position assist.
- The preview is single-player, local and not persisted: results disappear when you leave the
  results screen, and nothing is saved after a refresh.
- The invisible desktop fallback (D/F/J/K and arrows) assumes a physical QWERTY keyboard and is not
  advertised in the UI; every control that is shown is direct tile tapping.
- Easy/Hard were tuned and checked on synthesised test grooves and the bundled 16 s sample, not on a
  library of real songs; the sliders and manual edits remain the escape hatch.
- Dense charts are drawn on canvas and tested with 900 tiles, but extremely long songs are still
  loaded whole into memory (there is no streaming).
- No multiplayer, online rooms, leaderboards, accounts or cloud storage.

## Phase scope

Phase 4 is the rhythm-gameplay overhaul of the Chart Lab preview: a tall direct-input playfield,
long tiles, graded early hits, hold notes and retuned Easy pacing. It intentionally excludes
multiplayer, online rooms, leaderboards, accounts, rewards, external platforms, databases and
backend services. Gameplay still consumes the existing `Chart` in memory and adds no synthetic
events; the only chart-level change is the deterministic, opt-in hold plan, which the editor and
exporters never see.
