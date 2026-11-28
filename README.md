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
workers/analysis.worker.ts   worker entry: owns the signal, runs the pipeline
scripts/test-analysis.mts    Phase 1 headless checks + sample generation
scripts/test-chart.mts       Phase 2 headless checks (selection, lanes, edits, exports)
```

React components never contain generation logic. `lib/chart/*` is framework-free TypeScript and is
used unchanged by the tests, the UI and (in the future) a gameplay engine.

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
- `npm run typecheck`, `npm run lint`, `npm run build` — all clean; the static export includes the
  worker chunk.
- Browser pass (Chromium, production-like dev server): loaded the sample, analysed it, generated
  Easy (16 tiles) and Hard (49 tiles), selected a tile marker, changed its lane, nudged +20 ms,
  added a tile at the playhead, deleted it, undid the edit, confirmed a too-close add is refused,
  toggled the chart layer (selection survives), played for ~2.3 s with the clock and playhead
  advancing, exported JSON and CSV and validated the downloaded files, switched density and
  regenerated (49 → 28 tiles), and checked a 390 px viewport for horizontal overflow (none).
  Zero console errors.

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
- No gameplay, hit sounds, multiplayer or cloud storage yet — this phase ends at an editable,
  exportable chart on the song timeline.

## Phase scope

Phase 2 intentionally excludes the falling-tile gameplay engine, scoring, multiplayer, accounts,
databases and song libraries. The chart schema is designed so a future gameplay phase can consume
exported JSON (or the in-memory `Chart`) without changes.
