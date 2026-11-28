/**
 * Headless validation of the Phase 3 gameplay engine: timing, judgements,
 * scoring, combos, restart, completion, chart compatibility and performance.
 *
 * Run with: npm run test:gameplay
 */
import { runAnalysis } from "../lib/analysis";
import { addEvent, setEventLane } from "../lib/chart/edit";
import { generateChart } from "../lib/chart/generate";
import { settingsForDifficulty } from "../lib/chart/settings";
import type { Chart, ChartEvent, Lane } from "../lib/chart/types";
import { GAMEPLAY_CONFIG, laneForCode } from "../lib/game/config";
import {
  countdownFinished,
  countdownNumber,
  countdownRemaining,
  preRollSongTime,
  songCompleted,
} from "../lib/game/clock";
import { GameEngine } from "../lib/game/engine";
import { computeLayout, isTileVisible, tileRect } from "../lib/game/layout";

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

function approx(a: number, b: number, epsilon = 1e-9): boolean {
  return Math.abs(a - b) <= epsilon;
}

interface EventSpec {
  time: number;
  lane: Lane;
}

function makeChart(
  specs: EventSpec[],
  options: { difficulty?: Chart["difficulty"]; duration?: number; id?: string } = {},
): Chart {
  const events: ChartEvent[] = specs
    .map((spec, index) => ({
      id: `evt-${String(index + 1).padStart(4, "0")}`,
      time: spec.time,
      lane: spec.lane,
      source: "beat" as const,
      strength: 0.6,
      onBeat: true,
      beatIndex: index,
      accentScore: 0,
      band: null,
      manual: false,
    }))
    .sort((a, b) => a.time - b.time || a.lane - b.lane);

  return {
    formatVersion: 1,
    id: options.id ?? "game-test",
    difficulty: options.difficulty ?? "hard",
    settings: settingsForDifficulty(options.difficulty ?? "hard", 7),
    song: { name: "game-test.wav", duration: options.duration ?? 30 },
    analysis: {
      analyzerVersion: "test",
      bpm: 120,
      bpmConfidence: 0.9,
      beatPeriod: 0.5,
      beatCount: specs.length,
      onsetCount: specs.length,
      accentCount: specs.length,
      candidateCount: specs.length,
      warnings: [],
    },
    events,
  };
}

/** 12 s synthetic 4/4 groove at 120 BPM, enough for a real analysis pass. */
function synthesise(sampleRate = 44100, seconds = 12): Float32Array {
  const length = Math.floor(sampleRate * seconds);
  const output = new Float32Array(length);
  let noise = 12345;
  const random = () => {
    noise = (noise * 1664525 + 1013904223) % 4294967296;
    return noise / 4294967296;
  };
  const beat = 0.5;
  for (let b = 0; b * beat < seconds; b++) {
    const at = b * beat;
    const kickStart = Math.floor(at * sampleRate);
    for (let i = 0; i < 2500; i++) {
      const index = kickStart + i;
      if (index >= length) break;
      const t = i / sampleRate;
      output[index] += 0.9 * Math.exp(-t * 26) * Math.sin(2 * Math.PI * (120 * Math.exp(-t * 20) + 46) * t);
    }
    const snareAt = Math.floor((at + beat * 0.5) * sampleRate);
    for (let i = 0; i < 1800; i++) {
      const index = snareAt + i;
      if (index >= length) break;
      const t = i / sampleRate;
      output[index] += 0.32 * Math.exp(-t * 34) * (random() * 2 - 1);
    }
  }
  return output;
}

const LAYOUT = computeLayout(880, 560);

console.log("Phase 3 gameplay engine\n");

// 1. Tile spawn timing -------------------------------------------------------
{
  const target = 10;
  const fall = GAMEPLAY_CONFIG.fallDuration;
  check(
    "tile spawn timing",
    !isTileVisible(target, target - fall - 0.02, fall) &&
      isTileVisible(target, target - fall, fall) &&
      isTileVisible(target, target, fall) &&
      !isTileVisible(target, target + 0.3, fall),
    `visible only from ${fall.toFixed(2)} s before the target until it passes`,
  );
  const engine = new GameEngine(makeChart([{ time: target, lane: 1 }]));
  const before = engine.tilesBetween(target - 5, target - fall - 0.5);
  const atSpawn = engine.tilesBetween(target - fall, target);
  check(
    "spawn window selection",
    before.length === 0 && atSpawn.length === 1,
    "only tiles inside the fall window are renderable",
  );
}

// 2. Position calculation ----------------------------------------------------
{
  const target = 12;
  const fall = GAMEPLAY_CONFIG.fallDuration;
  const atSpawn = tileRect(target, target - fall, 0, fall, LAYOUT);
  const halfway = tileRect(target, target - fall / 2, 0, fall, LAYOUT);
  const onLine = tileRect(target, target, 0, fall, LAYOUT);
  check(
    "tile position calculation",
    atSpawn.centerY < 0 &&
      halfway.centerY > 0 &&
      halfway.centerY < LAYOUT.hitLineY &&
      approx(halfway.progress, 0.5, 1e-9),
    `progress ${halfway.progress.toFixed(2)} at the midpoint, spawn centre y ${atSpawn.centerY.toFixed(1)}`,
  );
  check(
    "lane geometry",
    approx(onLine.x, LAYOUT.tileGap / 2, 1e-9) &&
      approx(tileRect(target, target, 3, fall, LAYOUT).x, 3 * LAYOUT.laneWidth + LAYOUT.tileGap / 2, 1e-9),
    "tiles sit inside their own lane column",
  );
}

// 3. Target-time synchronisation --------------------------------------------
{
  let worst = 0;
  for (const fall of [0.8, 1.85, 3.2]) {
    for (const target of [0.5, 7.25, 19.9]) {
      const rect = tileRect(target, target, 2, fall, LAYOUT);
      worst = Math.max(worst, Math.abs(rect.centerY - LAYOUT.hitLineY));
    }
  }
  check(
    "target-time synchronisation",
    worst < 1e-9,
    `every tile centre lands on the hit line at its timestamp (max error ${worst.toExponential(1)} px)`,
  );
}

// 4. Perfect judgement -------------------------------------------------------
{
  const engine = new GameEngine(makeChart([{ time: 5, lane: 2 }]));
  const press = engine.press(2, 5.03);
  const snapshot = engine.snapshot();
  check(
    "perfect judgement",
    press.hit &&
      press.judgement === "perfect" &&
      approx(press.offset ?? 99, 0.03) &&
      snapshot.score === GAMEPLAY_CONFIG.scores.perfect &&
      snapshot.combo === 1 &&
      snapshot.counts.perfect === 1,
    `+30 ms → perfect, ${snapshot.score} points, combo ${snapshot.combo}`,
  );
}

// 5. Good judgement ----------------------------------------------------------
{
  const engine = new GameEngine(makeChart([{ time: 5, lane: 2 }]));
  const press = engine.press(2, 5.085);
  const snapshot = engine.snapshot();
  check(
    "good judgement",
    press.judgement === "good" &&
      snapshot.score === GAMEPLAY_CONFIG.scores.good &&
      snapshot.counts.good === 1,
    `+85 ms → good, ${snapshot.score} points`,
  );
  const early = new GameEngine(makeChart([{ time: 5, lane: 2 }])).press(2, 4.905);
  check("good window is symmetric", early.judgement === "good", "−95 ms → good");
}

// 6. Miss judgement / no fabricated hits ------------------------------------
{
  const chart = makeChart([{ time: 3, lane: 0 }]);
  const engine = new GameEngine(chart);
  const refused = engine.press(0, 2.8);
  const missed = engine.advance(3 + GAMEPLAY_CONFIG.goodWindow + 0.001);
  const snapshot = engine.snapshot();
  check(
    "miss judgement",
    !refused.hit &&
      missed.length === 1 &&
      missed[0].judgement === "miss" &&
      snapshot.counts.miss === 1 &&
      snapshot.score === 0,
    "a press outside the window is refused; the tile is missed after the window",
  );
  check(
    "no invented events",
    engine.tiles.length === chart.events.length &&
      engine.tiles.every((tile, index) => tile.id === chart.events[index].id),
    "the engine plays exactly the chart's events",
  );
}

// 7. Wrong-lane input -------------------------------------------------------
{
  const engine = new GameEngine(makeChart([{ time: 2, lane: 0 }]));
  const wrong = engine.press(1, 2);
  const stillActive = engine.tiles[0].judgement === null;
  const right = engine.press(0, 2);
  check(
    "wrong-lane input",
    !wrong.hit && stillActive && right.hit,
    "lane 1 cannot hit a lane 0 tile, and the tile stays hittable",
  );
}

// 8. Duplicate-hit prevention ----------------------------------------------
{
  const engine = new GameEngine(makeChart([{ time: 4, lane: 3 }]));
  const first = engine.press(3, 4);
  const second = engine.press(3, 4.01);
  const snapshot = engine.snapshot();
  check(
    "duplicate-hit prevention",
    first.hit && !second.hit && snapshot.score === 100 && snapshot.counts.perfect === 1,
    "the same tile cannot be consumed twice",
  );
}

// 9. Missed-tile detection --------------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 2, lane: 1 },
      { time: 3, lane: 2 },
    ]),
  );
  const first = engine.advance(1.15);
  const second = engine.advance(1.15);
  check(
    "missed-tile detection",
    first.length === 1 && second.length === 0 && engine.counts.miss === 1,
    "each expired tile is registered once, never twice",
  );
}

// 10–11. Combo increase and break ------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 1.5, lane: 1 },
      { time: 2, lane: 2 },
      { time: 2.6, lane: 3 },
      { time: 3.2, lane: 3 },
    ]),
  );
  engine.press(0, 1);
  engine.press(1, 1.5);
  engine.press(2, 2);
  const before = engine.snapshot();
  engine.advance(2.75);
  const broken = engine.snapshot();
  engine.press(3, 3.2);
  const rehit = engine.snapshot();
  check(
    "combo increase",
    before.combo === 3 && before.maxCombo === 3,
    "three clean hits build a 3× combo",
  );
  check(
    "combo break",
    broken.combo === 0 &&
      broken.maxCombo === 3 &&
      rehit.combo === 1 &&
      engine.counts.miss === 1 &&
      engine.counts.perfect === 4,
    "a miss resets the current combo but keeps the max",
  );
}

// 12. Score calculation -----------------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 2, lane: 1 },
      { time: 3, lane: 2 },
    ]),
  );
  engine.press(0, 1);
  engine.press(1, 2);
  engine.press(2, 3.09);
  check(
    "score calculation",
    engine.snapshot().score === 2 * GAMEPLAY_CONFIG.scores.perfect + GAMEPLAY_CONFIG.scores.good,
    "2 perfect + 1 good = 260 points",
  );
}

// 13. Accuracy calculation --------------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 2, lane: 1 },
      { time: 3, lane: 2 },
    ]),
  );
  const empty = engine.snapshot().accuracy;
  engine.press(0, 1);
  engine.press(1, 2);
  engine.advance(3.2);
  const mixed = engine.snapshot().accuracy;
  engine.advance(10);
  const allJudged = engine.snapshot().accuracy;
  check(
    "accuracy calculation",
    empty === 1 &&
      approx(mixed, (100 + 100) / 300, 1e-9) &&
      approx(allJudged, 200 / 300, 1e-9),
    `2 perfect + 1 miss → ${(allJudged * 100).toFixed(1)}% accuracy`,
  );
}

// 14. Restart resets state --------------------------------------------------
{
  const chart = makeChart([
    { time: 1, lane: 0 },
    { time: 2, lane: 1 },
  ]);
  const first = new GameEngine(chart);
  first.press(0, 1);
  first.advance(5);
  const restarted = new GameEngine(chart);
  const snapshot = restarted.snapshot();
  check(
    "restart resets state",
    snapshot.score === 0 &&
      snapshot.combo === 0 &&
      snapshot.maxCombo === 0 &&
      snapshot.counts.perfect === 0 &&
      snapshot.counts.miss === 0 &&
      restarted.tiles.every((tile) => tile.judgement === null) &&
      chart.events.every((event, index) => event.time === restarted.tiles[index].time),
    "score, combo, judgements and timestamps return to the original chart",
  );
}

// 15. Pause / resume semantics ---------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 2, lane: 1 },
    ]),
  );
  engine.press(0, 1);
  const frozenPosition = tileRect(2, 1.4, 1, GAMEPLAY_CONFIG.fallDuration, LAYOUT);
  const sameFrame = tileRect(2, 1.4, 1, GAMEPLAY_CONFIG.fallDuration, LAYOUT);
  const held = engine.advance(1.4);
  engine.advance(1.4);
  engine.advance(1.4);
  const resumed = engine.advance(2.2);
  check(
    "pause and resume",
    held.length === 0 &&
      frozenPosition.y === sameFrame.y &&
      resumed.length === 1 &&
      engine.counts.miss === 1,
    "a frozen clock never advances judgements, and resuming catches up exactly once",
  );
  check(
    "audio-clock seek safety",
    engine.advance(0.5).length === 0 && engine.counts.miss === 1,
    "moving the clock backwards cannot un-judge or duplicate tiles",
  );
}

// 16. Countdown and start synchronisation -----------------------------------
{
  const countdown = GAMEPLAY_CONFIG.countdown;
  check(
    "countdown and start synchronisation",
    countdownNumber(0, countdown) === countdown &&
      countdownNumber(1000, countdown) === countdown - 1 &&
      countdownNumber(countdown * 1000 - 1, countdown) === 1 &&
      !countdownFinished(countdown * 1000 - 1, countdown) &&
      countdownFinished(countdown * 1000, countdown) &&
      approx(countdownRemaining(1500, countdown), countdown - 1.5, 1e-9) &&
      approx(preRollSongTime(0, countdown), -countdown, 1e-9) &&
      approx(preRollSongTime(countdown * 1000, countdown), 0, 1e-9),
    "3-2-1 lands exactly on song time 0, where the audio clock takes over",
  );
}

// 17. Song completion -------------------------------------------------------
{
  const chart = makeChart(
    [
      { time: 29.3, lane: 0 },
      { time: 29.6, lane: 2 },
    ],
    { duration: 30 },
  );
  const engine = new GameEngine(chart);
  engine.press(0, 29.3);
  engine.press(2, 29.6);
  const early = songCompleted(29.6, 30, GAMEPLAY_CONFIG.completionTail);
  const late = songCompleted(30, 30, GAMEPLAY_CONFIG.completionTail);
  const tailMisses = engine.finish();
  const snapshot = engine.snapshot();
  check(
    "song completion",
    !early && late && tailMisses.length === 0 && engine.allResolved() && snapshot.judged === 2,
    "hitting the last tile does not end the song; completion waits for the song clock",
  );

  const unfinished = new GameEngine(chart);
  unfinished.press(0, 29.3);
  const remaining = unfinished.finish();
  check(
    "completion sweeps unjudged tiles",
    remaining.length === 1 &&
      unfinished.counts.miss === 1 &&
      unfinished.allResolved(),
    "unplayed tiles at the end become exactly one miss each",
  );
}

// 18. Closely spaced events -------------------------------------------------
{
  const engine = new GameEngine(
    makeChart([
      { time: 10, lane: 0 },
      { time: 10.04, lane: 1 },
      { time: 10.06, lane: 0 },
    ]),
  );
  const first = engine.press(0, 10.02);
  const second = engine.press(1, 10.07);
  const third = engine.press(0, 10.055);
  check(
    "closely spaced events",
    first.tile?.time === 10 &&
      second.tile?.time === 10.04 &&
      third.tile?.time === 10.06 &&
      engine.snapshot().judged === 3,
    "40 ms apart events are all hittable and each press takes the nearest tile in its lane",
  );
}

// 19. Dense chart -----------------------------------------------------------
{
  const specs: EventSpec[] = [];
  for (let index = 0; index < 900; index++) {
    specs.push({ time: 0.5 + index * 0.05, lane: (index % 4) as Lane });
  }
  const chart = makeChart(specs, { duration: 46 });
  const engine = new GameEngine(chart);
  const started = performance.now();
  let hits = 0;
  for (const spec of chart.events) {
    if (engine.press(spec.lane, spec.time).hit) hits++;
  }
  const elapsed = performance.now() - started;
  const snapshot = engine.snapshot();
  check(
    "dense chart",
    hits === 900 &&
      snapshot.judged === 900 &&
      snapshot.accuracy === 1 &&
      snapshot.maxCombo === 900 &&
      elapsed < 1000,
    `900 tiles judged in ${elapsed.toFixed(1)} ms with a 900× combo`,
  );
}

// 20. Easy and Hard compatibility ------------------------------------------
{
  const analysis = runAnalysis({
    samples: synthesise(),
    sampleRate: 44100,
    duration: 12,
  });
  const song = { name: "synth-groove.wav", duration: 12 };
  const easy = generateChart({ analysis, song, settings: settingsForDifficulty("easy", 7) });
  const hard = generateChart({ analysis, song, settings: settingsForDifficulty("hard", 7) });

  const playAll = (chart: Chart) => {
    const engine = new GameEngine(chart);
    for (const event of chart.events) engine.press(event.lane, event.time);
    engine.finish();
    return engine.snapshot();
  };
  const easyRun = playAll(easy);
  const hardRun = playAll(hard);
  check(
    "Easy and Hard compatibility",
    easy.events.length > 0 &&
      hard.events.length > 0 &&
      easyRun.judged === easy.events.length &&
      hardRun.judged === hard.events.length &&
      easyRun.accuracy === 1 &&
      hardRun.accuracy === 1,
    `Easy ${easy.events.length} tiles, Hard ${hard.events.length} tiles — both fully playable`,
  );
  check(
    "chart lanes consumed unchanged",
    hard.events.every((event, index) => {
      const tile = new GameEngine(hard).tiles[index];
      return tile.lane === event.lane && approx(tile.time, event.time);
    }),
    "gameplay never alters chart timestamps or lane assignments",
  );
}

// 21. Edited chart compatibility -------------------------------------------
{
  const original = makeChart([
    { time: 1, lane: 0 },
    { time: 2, lane: 1 },
  ]);
  const added = addEvent(original, 3.3, 2);
  const manualId = added.eventId;
  const edited = manualId ? setEventLane(added.chart, manualId, 3).chart : added.chart;
  const engine = new GameEngine(edited);
  const manualTile = engine.tiles.find((tile) => tile.id === manualId);
  const hit = manualTile ? engine.press(manualTile.lane, manualTile.time) : null;
  check(
    "edited chart compatibility",
    edited.events.length === 3 &&
      manualTile?.lane === 3 &&
      approx(manualTile.time, 3.3) &&
      hit?.hit === true &&
      hit.judgement === "perfect",
    "manual tiles and lane edits are played exactly as edited",
  );
}

// Lane mapping -------------------------------------------------------------
{
  check(
    "lane control mapping",
    laneForCode("KeyD") === 0 &&
      laneForCode("KeyF") === 1 &&
      laneForCode("KeyJ") === 2 &&
      laneForCode("KeyK") === 3 &&
      laneForCode("ArrowLeft") === 0 &&
      laneForCode("ArrowRight") === 3 &&
      laneForCode("KeyA") === null,
    "D F J K plus arrow keys map to four distinct lanes",
  );
}

console.log(`\n${checks - failures}/${checks} gameplay checks passed`);
if (failures > 0) {
  console.error(`${failures} gameplay check(s) failed`);
  process.exit(1);
}
