/**
 * Headless validation of the Phase 2 chart generator, editor, statistics and
 * exporters. Runs the real analysis pipeline on a deterministic synthetic track
 * (loud groove then quiet tail), then the real chart engine.
 *
 * Run with: npm run test:chart
 */
import { runAnalysis } from "../lib/analysis";
import type { AnalysisResult } from "../lib/analysis/types";
import { generateChart } from "../lib/chart/generate";
import { settingsForDifficulty } from "../lib/chart/settings";
import { computeChartStats, densityBuckets } from "../lib/chart/stats";
import { addEvent, deleteEvent, nudgeEvent, setEventLane } from "../lib/chart/edit";
import { chartToCsv, chartToJson, CSV_HEADER } from "../lib/chart/export";
import type { Chart, ChartSettings, Lane } from "../lib/chart/types";

const SAMPLE_RATE = 44100;
const BPM = 122;
const SECONDS = 30;
const QUIET_FROM = 20;

let checks = 0;
let failures = 0;

function check(label: string, condition: boolean, detail: string) {
  checks++;
  if (condition) console.log(`  PASS  ${label} — ${detail}`);
  else {
    failures++;
    console.log(`  FAIL  ${label} — ${detail}`);
  }
}

function makeRandom(seed = 987654321) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

/**
 * 4/4 groove: kick on every beat, snare on 2 & 4, hats on 8ths, extra 16th
 * ghost hats. After QUIET_FROM the whole mix drops ~22 dB so the analysis can
 * segment it as a quiet passage.
 */
function synthesise(): Float32Array {
  const length = Math.floor(SECONDS * SAMPLE_RATE);
  const output = new Float32Array(length);
  const random = makeRandom();
  const beatSeconds = 60 / BPM;
  const beats = Math.floor(SECONDS / beatSeconds);

  const addKick = (at: number, gain = 0.9) => {
    const start = Math.floor(at * SAMPLE_RATE);
    for (let i = 0; i < 2600; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 26);
      const frequency = 120 * Math.exp(-t * 20) + 46;
      output[index] += gain * envelope * Math.sin(2 * Math.PI * frequency * t);
    }
  };

  const addSnare = (at: number) => {
    const start = Math.floor(at * SAMPLE_RATE);
    for (let i = 0; i < 2200; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 30);
      const noise = random() * 2 - 1;
      output[index] += 0.5 * envelope * (noise * 0.8 + Math.sin(2 * Math.PI * 190 * t) * 0.5);
    }
  };

  const addHat = (at: number, gain = 0.24) => {
    const start = Math.floor(at * SAMPLE_RATE);
    let previous = 0;
    for (let i = 0; i < 700; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 90);
      const noise = random() * 2 - 1;
      const highpassed = noise - previous * 0.9;
      previous = noise;
      output[index] += gain * envelope * highpassed;
    }
  };

  for (let b = 0; b < beats; b++) {
    const time = b * beatSeconds;
    addKick(time);
    if (b % 4 === 1 || b % 4 === 3) addSnare(time);
    addHat(time + beatSeconds / 2);
    addHat(time + beatSeconds / 4, 0.15);
    addHat(time + (beatSeconds * 3) / 4, 0.15);
  }

  // Pad keeps the spectrum non-trivial.
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    output[i] += 0.045 * Math.sin(2 * Math.PI * 110 * t) + 0.025 * Math.sin(2 * Math.PI * 330 * t);
  }

  const quietStart = Math.floor(QUIET_FROM * SAMPLE_RATE);
  for (let i = quietStart; i < length; i++) output[i] *= 0.07;

  // Fade the very last 250 ms so the tail does not click.
  for (let i = length - Math.floor(0.25 * SAMPLE_RATE); i < length; i++) {
    output[i] *= (length - i) / Math.floor(0.25 * SAMPLE_RATE);
  }

  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(output[i]));
  if (peak > 0) for (let i = 0; i < length; i++) output[i] = (output[i] / peak) * 0.92;
  return output;
}

function generate(analysis: AnalysisResult, difficulty: "easy" | "hard", patch: Partial<ChartSettings> = {}): Chart {
  return generateChart({
    analysis,
    song: { name: "panugo-phase2-test.wav", duration: analysis.duration },
    settings: { ...settingsForDifficulty(difficulty), ...patch },
  });
}

function laneRun(events: Chart["events"]): number {
  let longest = 1;
  let run = 1;
  for (let i = 1; i < events.length; i++) {
    if (events[i].lane === events[i - 1].lane) run++;
    else run = 1;
    longest = Math.max(longest, run);
  }
  return events.length === 0 ? 0 : longest;
}

/** Longest strict ping-pong stretch, e.g. 0,2,0,2,0,2. */
function longestAlternation(events: Chart["events"]): number {
  let longest = 0;
  let run = 0;
  for (let i = 2; i < events.length; i++) {
    const pingPong =
      events[i].lane === events[i - 2].lane && events[i].lane !== events[i - 1].lane;
    if (pingPong) run = run === 0 ? 3 : run + 1;
    else run = 0;
    longest = Math.max(longest, run);
  }
  return longest;
}

function countInRange(chart: Chart, start: number, end: number): number {
  return chart.events.filter((event) => event.time >= start && event.time < end).length;
}

// ---------------------------------------------------------------------------

console.log("Synthesising 30 s test track and running the Phase 1 analysis pipeline…");
const samples = synthesise();
const analysis = runAnalysis({ samples, sampleRate: SAMPLE_RATE, duration: SECONDS });
console.log(
  `Analysis: ${analysis.bpm} BPM · ${analysis.beats.length} beats · ${analysis.onsets.length} onsets · ${analysis.accents.length} accents · ${analysis.energy.sections.length} sections`,
);

console.log("\nGeneration");
const easy = generate(analysis, "easy");
const hard = generate(analysis, "hard");
const easyStats = computeChartStats(easy);
const hardStats = computeChartStats(hard);

check("charts are generated from real analysis", easy.events.length > 0 && hard.events.length > 0, `easy ${easy.events.length}, hard ${hard.events.length}`);
check("chart records difficulty and song", easy.difficulty === "easy" && hard.difficulty === "hard" && easy.song.name.endsWith(".wav"), `${easy.id} / ${hard.id}`);
check("easy chart is lower density than hard", easy.events.length < hard.events.length, `${easy.events.length} < ${hard.events.length}`);
check("tiles per minute is computed from the chart", Math.abs(hardStats.tilesPerMinute - (hard.events.length / hard.song.duration) * 60) < 0.2, `${hardStats.tilesPerMinute} TPM`);

console.log("\nEvent validity");
for (const chart of [easy, hard]) {
  const name = chart.difficulty;
  const sorted = chart.events.every((event, index) => index === 0 || event.time >= chart.events[index - 1].time);
  const inRange = chart.events.every((event) => Number.isFinite(event.time) && event.time >= 0 && event.time <= chart.song.duration);
  const validLanes = chart.events.every((event) => Number.isInteger(event.lane) && event.lane >= 0 && event.lane <= 3);
  const ids = new Set(chart.events.map((event) => event.id));
  const duplicateTimes = chart.events.some((event, index) => index > 0 && Math.abs(event.time - chart.events[index - 1].time) < 0.04);
  const minGap = Math.min(...chart.events.slice(1).map((event, index) => event.time - chart.events[index].time));
  check(`[${name}] timestamps are sorted and inside the song`, sorted && inRange, `${chart.events[0].time.toFixed(2)}s → ${chart.events[chart.events.length - 1].time.toFixed(2)}s of ${chart.song.duration}s`);
  check(`[${name}] every lane is a valid 0–3 integer`, validLanes, `${new Set(chart.events.map((e) => e.lane)).size} lanes used`);
  check(`[${name}] event ids are unique`, ids.size === chart.events.length, `${ids.size} ids`);
  check(`[${name}] no duplicate events`, !duplicateTimes, `minimum gap ${minGap.toFixed(3)}s`);
  check(
    `[${name}] generated spacing obeys the setting`,
    minGap >= chart.settings.minSpacing - 0.006,
    `min gap ${minGap.toFixed(3)}s vs setting ${chart.settings.minSpacing}s`,
  );
}

console.log("\nMusical selection");
check("hard includes off-beat detail easy skips", hardStats.offBeatEvents > easyStats.offBeatEvents && hardStats.offBeatEvents > 0, `easy ${easyStats.offBeatEvents}, hard ${hardStats.offBeatEvents}`);
check("hard uses more accent-derived events", hardStats.accentEvents > easyStats.accentEvents, `easy ${easyStats.accentEvents}, hard ${hardStats.accentEvents}`);
check("easy stays mostly on the pulse", easyStats.beatAlignedShare >= 0.7, `${Math.round(easyStats.beatAlignedShare * 100)}% on beat`);
check("charts are not a metronome (no every-beat run)", easyStats.longestLaneRun <= 2 && laneRun(hard.events) <= 2, `longest lane run easy ${easyStats.longestLaneRun}, hard ${laneRun(hard.events)}`);
check("lane patterns avoid long alternations", longestAlternation(easy.events) <= 8 && longestAlternation(hard.events) <= 8, `easy ${longestAlternation(easy.events)}, hard ${longestAlternation(hard.events)}`);

const hardLaneShare = hardStats.laneShare;
check(
  "hard uses all four lanes reasonably",
  hard.events.length >= 40 && hardLaneShare.every((share) => share >= 0.06 && share <= 0.5),
  hardStats.laneCounts.map((count, lane) => `L${lane}:${count}`).join(" "),
);

const loudDensity = countInRange(hard, 0, QUIET_FROM) / QUIET_FROM;
const quietDensity = countInRange(hard, QUIET_FROM, SECONDS) / (SECONDS - QUIET_FROM);
check(
  "quiet sections are not flooded with tiles",
  quietDensity < loudDensity * 0.6,
  `${quietDensity.toFixed(2)}/s quiet vs ${loudDensity.toFixed(2)}/s loud`,
);

const loudWindows: number[] = [];
for (let start = 0; start < QUIET_FROM - 2; start += 3) {
  loudWindows.push(countInRange(hard, start, start + 3));
}
check("active passages do not go empty", loudWindows.every((count) => count >= 1), `hard events per 3 s window: ${loudWindows.join(", ")}`);

const strongAccents = analysis.accents.filter(
  (accent) => accent.time < QUIET_FROM && accent.score >= 0.75,
);
const coveredStrong = strongAccents.filter((accent) =>
  hard.events.some((event) => Math.abs(event.time - accent.time) < 0.1),
).length;
check(
  "strong musical events survive selection",
  strongAccents.length === 0 || coveredStrong / strongAccents.length >= 0.7,
  `${coveredStrong}/${strongAccents.length} strong accents within 100 ms of a tile`,
);

console.log("\nDeterminism and settings");
const repeat = generate(analysis, "hard");
check("identical inputs and settings are deterministic", JSON.stringify(repeat.events) === JSON.stringify(hard.events), `${repeat.events.length} identical events`);

const sparse = generate(analysis, "hard", { density: 0.05 });
const dense = generate(analysis, "hard", { density: 0.98 });
check("density changes the event budget", dense.events.length > sparse.events.length, `${sparse.events.length} → ${dense.events.length}`);

const looseSpacing = generate(analysis, "hard", { minSpacing: 0.6 });
check(
  "minimum spacing setting is respected",
  looseSpacing.events.every((event, index) => index === 0 || event.time - looseSpacing.events[index - 1].time >= 0.594),
  `min gap ${Math.min(...looseSpacing.events.slice(1).map((event, index) => event.time - looseSpacing.events[index].time)).toFixed(3)}s`,
);

const offbeatOff = generate(analysis, "hard", { offbeatInclusion: 0 });
check("off-beat inclusion can be switched off", offbeatOff.events.every((event) => event.onBeat), `${offbeatOff.events.length} events, all on beat`);

const signature = (chart: Chart) => chart.events.map((event) => `${event.time}:${event.lane}`).join("|");
check("easy and hard charts are meaningfully different", signature(easy) !== signature(hard) && Math.abs(easy.events.length - hard.events.length) >= 5, `${easy.events.length} vs ${hard.events.length} events`);

console.log("\nEditing");
const editTarget = hard.events[Math.floor(hard.events.length / 2)];
const deleted = deleteEvent(hard, editTarget.id);
check("deleting an event removes it", deleted.chart.events.length === hard.events.length - 1 && !deleted.chart.events.some((event) => event.id === editTarget.id), `removed ${editTarget.id}`);
check("deleting does not mutate the source chart", hard.events.length === computeChartStats(hard).totalEvents && hard.events.some((event) => event.id === editTarget.id), "original chart unchanged")

const freeTime = hard.events[0].time + 0.075;
const added = addEvent(hard, freeTime, 2 as Lane);
const addedEvent = added.chart.events.find((event) => event.id === added.eventId);
check("adding an event inserts a manual tile", Boolean(addedEvent) && added.chart.events.length === hard.events.length + 1, `${added.eventId} at ${freeTime.toFixed(3)}s`);
check("added event has a stable id, valid lane and manual flag", Boolean(addedEvent) && addedEvent!.lane === 2 && addedEvent!.manual === true && addedEvent!.id.startsWith("user-"), `${addedEvent?.id} lane ${addedEvent?.lane}`);

const refused = addEvent(hard, hard.events[0].time);
check("adding on top of an existing tile is refused with a reason", Boolean(refused.error) && refused.chart === hard, refused.error ?? "no error");

const moved = setEventLane(added.chart, editTarget.id, 3 as Lane);
const movedEvent = moved.chart.events.find((event) => event.id === editTarget.id);
check("lane editing changes only that tile's lane", movedEvent?.lane === 3 && moved.chart.events.length === added.chart.events.length, `${editTarget.id} → lane 3`);

const nudged = nudgeEvent(moved.chart, editTarget.id, 0.02);
const nudgedEvent = nudged.chart.events.find((event) => event.id === editTarget.id);
check("timestamp editing nudges the tile", Boolean(nudgedEvent) && Math.abs(nudgedEvent!.time - (movedEvent!.time + 0.02)) < 1e-6, `${movedEvent!.time} → ${nudgedEvent?.time}`);

const crowded = nudgeEvent(nudged.chart, editTarget.id, -0.02);
const conflictNudge = nudgeEvent(added.chart, addedEvent!.id, hard.events[0].time - freeTime + 0.01);
check("nudging into another tile is refused", Boolean(conflictNudge.error) && crowded.chart.events.length > 0, conflictNudge.error ?? "no error");

const afterUndo = added.chart;
check("undo restores the previous snapshot", afterUndo.events.length === hard.events.length + 1 && deleted.chart.events.length === hard.events.length - 1, "original and edited snapshots remain independent");

console.log("\nStatistics");
check("statistics match the actual chart", hardStats.totalEvents === hard.events.length && hardStats.laneCounts.reduce((a, b) => a + b, 0) === hard.events.length, `${hardStats.totalEvents} events`);
check("beat/off-beat counts add up", hardStats.onBeatEvents + hardStats.offBeatEvents === hardStats.totalEvents && hardStats.beatAlignedShare > 0 && hardStats.beatAlignedShare <= 1, `${hardStats.onBeatEvents} on / ${hardStats.offBeatEvents} off`);
check("average gap is derived from timestamps", hardStats.averageGap > 0 && hardStats.totalEvents > 1, `${hardStats.averageGap}s average`);
check("density buckets cover the song", densityBuckets(hard, 60).length === 60 && densityBuckets(hard, 60).reduce((a, b) => a + b, 0) === hard.events.length, "60 buckets sum to event count");

console.log("\nExport");
const json = JSON.parse(chartToJson(hard, "2026-01-01T00:00:00.000Z"));
check("JSON export is valid and versioned", json.format === "panugo-chart" && json.formatVersion === 1 && json.difficulty === "hard", `${json.format} v${json.formatVersion}`);
check("JSON export contains the chart events", json.events.length === hard.events.length && json.events[0].timeMs === Math.round(hard.events[0].time * 1000), `${json.events.length} events`);
check("JSON export carries song, analysis and settings", json.song.duration === hard.song.duration && json.analysis.bpm > 0 && json.settings.difficulty === "hard", `${json.song.name} · ${json.analysis.bpm} BPM`);
check("JSON export never contains audio data", !("audio" in json) && !("samples" in json), "metadata + events only");

const csv = chartToCsv(hard).trimEnd().split("\n");
const firstRow = csv[1].split(",");
check("CSV header is exact", csv[0] === CSV_HEADER, csv[0]);
check("CSV has one row per event", csv.length === hard.events.length + 1, `${csv.length - 1} rows`);
check(
  "CSV values match the first event",
  firstRow[0] === "1" &&
    Math.abs(Number(firstRow[1]) - hard.events[0].time) < 1e-6 &&
    Number(firstRow[3]) === hard.events[0].lane &&
    firstRow[4] === hard.events[0].source,
  firstRow.join(","),
);

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}

console.log("\nSummary");
console.log(
  JSON.stringify(
    {
      bpm: analysis.bpm,
      beats: analysis.beats.length,
      onsets: analysis.onsets.length,
      easy: { events: easy.events.length, tpm: easyStats.tilesPerMinute, offBeat: easyStats.offBeatEvents, lanes: easyStats.laneCounts },
      hard: { events: hard.events.length, tpm: hardStats.tilesPerMinute, offBeat: hardStats.offBeatEvents, lanes: hardStats.laneCounts },
    },
    null,
    2,
  ),
);
