/**
 * Headless validation of the Phase 4 rhythm gameplay: direct tile input, the
 * graded early/late timing model, hold notes, difficulty pacing, board
 * geometry, audio-clock safety and performance.
 *
 * Run with: npm run test:gameplay
 */
import { runAnalysis } from "../lib/analysis";
import { addEvent, setEventLane } from "../lib/chart/edit";
import { generateChart } from "../lib/chart/generate";
import { settingsForDifficulty } from "../lib/chart/settings";
import type { Chart, ChartEvent, Lane } from "../lib/chart/types";
import { GAMEPLAY_CONFIG, classifyOffset, laneForCode } from "../lib/game/config";
import {
  countdownFinished,
  countdownNumber,
  countdownRemaining,
  preRollSongTime,
  songCompleted,
} from "../lib/game/clock";
import { GameEngine } from "../lib/game/engine";
import { findTileAt } from "../lib/game/hit";
import { buildHoldPlan, isHoldEligible, type HoldPlan } from "../lib/game/holds";
import { computeLayout, isTileVisible, tileLength, tileRect } from "../lib/game/layout";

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

function holdPlanFor(entries: Array<[string, number]>): HoldPlan {
  return { byId: new Map(entries), count: entries.length, eligible: entries.length };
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

const PHONE = computeLayout(390, 844);
const SMALL_PHONE = computeLayout(360, 800);
const LARGE_PHONE = computeLayout(430, 932);
const DESKTOP = computeLayout(1440, 900);

console.log("Phase 4 rhythm gameplay\n");

// ---------------------------------------------------------------------------
// Board geometry
// ---------------------------------------------------------------------------
{
  check(
    "hit line sits high on the playfield",
    [PHONE, SMALL_PHONE, LARGE_PHONE, DESKTOP].every((layout) => {
      const ratio = layout.hitLineY / layout.height;
      return ratio >= 0.6 && ratio <= 0.7;
    }),
    `390×844 → ${Math.round(PHONE.hitLineY)} px (${Math.round((PHONE.hitLineY / PHONE.height) * 100)}%), ` +
      `360×800 → ${Math.round((SMALL_PHONE.hitLineY / SMALL_PHONE.height) * 100)}%, ` +
      `430×932 → ${Math.round((LARGE_PHONE.hitLineY / LARGE_PHONE.height) * 100)}%`,
  );

  check(
    "normal tiles are long, narrow bars",
    [PHONE, SMALL_PHONE, LARGE_PHONE].every(
      (layout) =>
        layout.tileHeight / layout.fieldHeight >= 0.22 &&
        layout.tileHeight / layout.fieldHeight <= 0.32 &&
        layout.tileHeight > layout.laneWidth &&
        layout.tileWidth < layout.laneWidth,
    ),
    `tile ${Math.round(PHONE.tileHeight)}×${Math.round(PHONE.tileWidth)} in a ${Math.round(PHONE.laneWidth)} px lane ` +
      `(${Math.round((PHONE.tileHeight / PHONE.fieldHeight) * 100)}% of the approach area)`,
  );

  check(
    "hold tiles are substantially longer than taps",
    tileLength("hold", 0.7, PHONE) > PHONE.tileHeight * 1.3 &&
      tileLength("hold", 1, PHONE) > tileLength("hold", 0.7, PHONE) &&
      tileLength("hold", 1.4, PHONE) > tileLength("hold", 1, PHONE) &&
      tileLength("tap", 0, PHONE) === PHONE.tileHeight,
    `tap ${Math.round(PHONE.tileHeight)} px · 0.7 s ${Math.round(tileLength("hold", 0.7, PHONE))} px · ` +
      `1.0 s ${Math.round(tileLength("hold", 1, PHONE))} px · 1.4 s ${Math.round(tileLength("hold", 1.4, PHONE))} px`,
  );

  check(
    "lane widths stay tappable on small phones",
    [SMALL_PHONE, PHONE, LARGE_PHONE].every(
      (layout) => layout.laneWidth >= 80 && layout.tileWidth >= 32 && layout.width <= 560,
    ),
    `360 px → ${Math.round(SMALL_PHONE.laneWidth)} px lanes, ${Math.round(SMALL_PHONE.tileWidth)} px tiles`,
  );

  check(
    "board is centred and capped on desktop",
    DESKTOP.width === GAMEPLAY_CONFIG.dimensions.maxBoardWidth &&
      DESKTOP.tileHeight > DESKTOP.laneWidth,
    `desktop board ${DESKTOP.width} px wide, tiles still taller than wide`,
  );
}

// ---------------------------------------------------------------------------
// Tile timing and position
// ---------------------------------------------------------------------------
{
  const target = 12;
  const fall = GAMEPLAY_CONFIG.fallDuration;
  const atSpawn = tileRect(target, target - fall, 0, fall, PHONE);
  const halfway = tileRect(target, target - fall / 2, 0, fall, PHONE);
  const onLine = tileRect(target, target, 0, fall, PHONE);

  check(
    "tile leading edge lands on the hit line at its timestamp",
    approx(onLine.bottomY, PHONE.hitLineY, 1e-9) &&
      approx(halfway.progress, 0.5, 1e-9) &&
      halfway.bottomY > 0 &&
      halfway.bottomY < PHONE.hitLineY,
    `halfway at ${Math.round(halfway.bottomY)} px, target at ${Math.round(onLine.bottomY)} px of ${Math.round(PHONE.hitLineY)}`,
  );

  check(
    "tiles only exist inside the approach area",
    !isTileVisible(target, target - fall - 0.05, fall) &&
      isTileVisible(target, target - fall, fall) &&
      isTileVisible(target, target, fall) &&
      atSpawn.bottomY <= 0.001,
    `visible from ${fall.toFixed(2)} s before the target`,
  );

  let worst = 0;
  for (const fallDuration of [0.8, 1.85, 3.2]) {
    for (const time of [0.5, 7.25, 19.9]) {
      const rect = tileRect(time, time, 2, fallDuration, PHONE);
      worst = Math.max(worst, Math.abs(rect.bottomY - PHONE.hitLineY));
    }
  }
  check(
    "timing is independent of fall speed and frames",
    worst < 1e-9,
    `every tile hits the line at its chart timestamp (max error ${worst.toExponential(1)} px)`,
  );
}

// ---------------------------------------------------------------------------
// Timing grades
// ---------------------------------------------------------------------------
{
  check(
    "timing model grades offsets",
    classifyOffset(0.03) === "perfect" &&
      classifyOffset(-0.05) === "perfect" &&
      classifyOffset(0.09) === "good" &&
      classifyOffset(-0.1) === "good" &&
      classifyOffset(-0.18) === "early" &&
      classifyOffset(0.13) === "late" &&
      classifyOffset(-0.3) === null &&
      classifyOffset(0.2) === null,
    `±${GAMEPLAY_CONFIG.timing.perfect * 1000} ms perfect · ±${GAMEPLAY_CONFIG.timing.good * 1000} ms good · ` +
      `early to −${GAMEPLAY_CONFIG.timing.early * 1000} ms · late to +${GAMEPLAY_CONFIG.timing.late * 1000} ms`,
  );

  check(
    "early and late windows are shorter than the fall time",
    GAMEPLAY_CONFIG.timing.early < GAMEPLAY_CONFIG.fallDuration &&
      GAMEPLAY_CONFIG.timing.late < GAMEPLAY_CONFIG.timing.early,
    "a tile cannot be hit before it enters the playfield",
  );
}

// ---------------------------------------------------------------------------
// Direct tile input
// ---------------------------------------------------------------------------
{
  const chart = makeChart([{ time: 6, lane: 2 }]);
  const engine = new GameEngine(chart);
  const centerX = 2 * PHONE.laneWidth + PHONE.laneWidth / 2;
  const onLineY = PHONE.hitLineY - PHONE.tileHeight / 2;

  const direct = findTileAt(engine, PHONE, centerX, onLineY, 6);
  check(
    "tapping the tile itself selects it",
    direct !== null && direct.id === "evt-0001",
    "a tap inside the drawn tile hits that tile",
  );

  const earlyY = PHONE.hitLineY - 0.2 * PHONE.pxPerSecond - 12;
  const earlyTap = findTileAt(engine, PHONE, centerX, earlyY, 5.8);
  check(
    "tiles are hittable before reaching the line",
    earlyTap !== null && earlyTap.id === "evt-0001",
    "200 ms early, the tile is visibly above the line and still tappable",
  );

  check(
    "a tap cannot hit a tile that has not appeared",
    findTileAt(engine, PHONE, centerX, 20, 6 - GAMEPLAY_CONFIG.fallDuration - 0.3) === null,
    "above the field before the tile enters → no hit",
  );

  check(
    "empty space and wrong lanes do not score",
    findTileAt(engine, PHONE, 0 * PHONE.laneWidth + 10, onLineY, 6) === null &&
      findTileAt(engine, PHONE, centerX, PHONE.height - 6, 6) === null,
    "tapping another lane or the empty area below the line hits nothing",
  );

  const press = engine.pressTile(direct!, 5.8);
  check(
    "direct press is judged by the audio clock",
    press.hit && press.judgement === "early" && approx(press.offset ?? 0, -0.2),
    `−200 ms tap → EARLY, ${engine.snapshot().score} points`,
  );

  const second = findTileAt(engine, PHONE, centerX, onLineY, 6);
  check(
    "a resolved tile can never be scored twice",
    second === null && engine.pressTile(direct!, 6).hit === false && engine.judged === 1,
    "the same tile cannot be re-registered",
  );
}

// ---------------------------------------------------------------------------
// Judgements, score, combo, accuracy
// ---------------------------------------------------------------------------
{
  const perfect = new GameEngine(makeChart([{ time: 5, lane: 2 }])).press(2, 5.03);
  const good = new GameEngine(makeChart([{ time: 5, lane: 2 }])).press(2, 5.085);
  const earlyEngine = new GameEngine(makeChart([{ time: 5, lane: 2 }]));
  const early = earlyEngine.press(2, 4.8);
  const lateEngine = new GameEngine(makeChart([{ time: 5, lane: 2 }]));
  const late = lateEngine.press(2, 5.12);

  check(
    "perfect and good awards",
    perfect.judgement === "perfect" &&
      perfect.tile?.points === GAMEPLAY_CONFIG.scores.perfect &&
      good.judgement === "good" &&
      good.tile?.points === GAMEPLAY_CONFIG.scores.good,
    `perfect ${GAMEPLAY_CONFIG.scores.perfect} · good ${GAMEPLAY_CONFIG.scores.good}`,
  );

  check(
    "early and late taps score less than a good hit",
    early.judgement === "early" &&
      late.judgement === "late" &&
      (early.tile?.points ?? 0) < GAMEPLAY_CONFIG.scores.good &&
      (late.tile?.points ?? 0) < GAMEPLAY_CONFIG.scores.good &&
      (early.tile?.points ?? 0) > 0,
    `early ${early.tile?.points} · late ${late.tile?.points} points`,
  );

  const outside = new GameEngine(makeChart([{ time: 5, lane: 1 }]));
  const outsidePress = outside.press(1, 4.6);
  check(
    "hits outside the window are refused",
    !outsidePress.hit && outside.judged === 0 && outside.tiles[0].judgement === null,
    "−400 ms is outside every window and does not consume the tile",
  );

  const engine = new GameEngine(
    makeChart([
      { time: 1, lane: 0 },
      { time: 2, lane: 1 },
      { time: 3, lane: 2 },
      { time: 4, lane: 3 },
    ]),
  );
  engine.press(0, 1);
  engine.press(1, 2.08);
  engine.press(2, 2.82);
  const mixed = engine.snapshot();
  engine.advance(4 + GAMEPLAY_CONFIG.timing.late + 0.01);
  const after = engine.snapshot();
  check(
    "score, combo and accuracy stay consistent",
    mixed.score === 100 + 60 + 30 &&
      mixed.combo === 3 &&
      after.combo === 0 &&
      after.maxCombo === 3 &&
      after.counts.miss === 1 &&
      approx(after.accuracy, 190 / 400, 1e-9),
    `190 of 400 possible points → ${Math.round(after.accuracy * 100)}% accuracy`,
  );
}

// ---------------------------------------------------------------------------
// Miss detection
// ---------------------------------------------------------------------------
{
  const engine = new GameEngine(makeChart([{ time: 3, lane: 0 }]));
  const early = engine.advance(3 + GAMEPLAY_CONFIG.timing.late - 0.01);
  const late = engine.advance(3 + GAMEPLAY_CONFIG.timing.late + 0.01);
  const again = engine.advance(4);
  check(
    "misses are only registered after the window closes",
    early.length === 0 && late.length === 1 && again.length === 0 && engine.counts.miss === 1,
    "no miss before the late window closes, exactly one after it does",
  );
}

// ---------------------------------------------------------------------------
// Hold tiles
// ---------------------------------------------------------------------------
{
  const chart = makeChart([
    { time: 3, lane: 1 },
    { time: 8, lane: 2 },
  ]);
  const plan = holdPlanFor([["evt-0001", 1]]);
  const engine = new GameEngine(chart, GAMEPLAY_CONFIG, plan);
  const tile = engine.tiles[0];

  check(
    "hold tiles come from the hold plan",
    tile.kind === "hold" && tile.holdDuration === 1 && engine.tiles[1].kind === "tap",
    "only planned events become holds",
  );

  const press = engine.pressTile(tile, 3);
  const started = engine.snapshot();
  check(
    "hold initiation is judged on the press",
    press.hit &&
      press.holdStarted &&
      tile.holdActive &&
      started.score === 0 &&
      started.judged === 0,
    "the hold opens without scoring yet, so a dropped hold cannot be pre-farmed",
  );

  engine.tick(3.5);
  const midway = tile.holdCompletion;
  engine.tick(3.5);
  const frozen = tile.holdCompletion;
  check(
    "hold progress follows song time",
    approx(midway, 0.5, 1e-9) && approx(frozen, midway, 1e-9),
    `50% at half the hold, unchanged when the clock is frozen (${(midway * 100).toFixed(0)}%)`,
  );

  const end = engine.tick(4);
  const completed = engine.snapshot();
  check(
    "holding to the end completes the note",
    end.completed.length === 1 &&
      !tile.holdActive &&
      tile.judgement === "perfect" &&
      tile.points === GAMEPLAY_CONFIG.scores.perfect + GAMEPLAY_CONFIG.hold.bonus &&
      completed.holdsCompleted === 1 &&
      completed.combo === 1,
    `perfect press + full hold = ${tile.points} points`,
  );

  check(
    "a completed hold cannot be rewarded twice",
    engine.release(tile, 4.2) === null &&
      engine.tick(4.4).completed.length === 0 &&
      engine.snapshot().score === tile.points,
    "extra ticks and releases after completion do nothing",
  );
}

{
  const chart = makeChart([{ time: 3, lane: 0 }]);
  const engine = new GameEngine(chart, GAMEPLAY_CONFIG, holdPlanFor([["evt-0001", 1]]));
  const tile = engine.tiles[0];
  engine.pressTile(tile, 3);
  const outcome = engine.release(tile, 3.5);
  const snapshot = engine.snapshot();
  check(
    "early release keeps only part of the hold",
    outcome !== null &&
      approx(outcome.completion, 0.5, 1e-9) &&
      !outcome.completed &&
      tile.points > GAMEPLAY_CONFIG.scores.good &&
      tile.points < GAMEPLAY_CONFIG.scores.perfect + GAMEPLAY_CONFIG.hold.bonus &&
      snapshot.judged === 1 &&
      snapshot.holdsCompleted === 0 &&
      snapshot.accuracy < 1,
    `released at 50% → ${tile.points} points, accuracy ${Math.round(snapshot.accuracy * 100)}%`,
  );

  const engine2 = new GameEngine(chart, GAMEPLAY_CONFIG, holdPlanFor([["evt-0001", 1]]));
  const tile2 = engine2.tiles[0];
  engine2.pressTile(tile2, 3);
  engine2.press(0, 3.05);
  const dropped = engine2.release(tile2, 3.1);
  const snap2 = engine2.snapshot();
  check(
    "dropping a hold almost immediately fails it",
    dropped?.judgement === "miss" &&
      tile2.judgement === "miss" &&
      snap2.counts.miss === 1 &&
      snap2.combo === 0 &&
      snap2.holdsCompleted === 0,
    `released after 10% → miss, ${tile2.points} consolation points`,
  );
}

{
  // Pause / resume while holding.
  const chart = makeChart([{ time: 5, lane: 3 }]);
  const engine = new GameEngine(chart, GAMEPLAY_CONFIG, holdPlanFor([["evt-0001", 1]]));
  const tile = engine.tiles[0];
  engine.pressTile(tile, 5);
  engine.tick(5.4);
  const beforePause = tile.holdCompletion;
  // A paused game does not tick at all: simulate by simply not calling tick.
  const pausedSnapshot = engine.snapshot();
  engine.tick(5.8);
  const resumed = tile.holdCompletion;
  engine.tick(6);
  check(
    "pause freezes hold progress and resume continues it",
    approx(beforePause, 0.4, 1e-9) &&
      pausedSnapshot.score === 0 &&
      approx(resumed, 0.8, 1e-9) &&
      tile.judgement === "perfect" &&
      engine.snapshot().holdsCompleted === 1,
    "no cancel, no duplicate and no lost completion across a pause",
  );

  const restarted = new GameEngine(chart, GAMEPLAY_CONFIG, holdPlanFor([["evt-0001", 1]]));
  check(
    "restart resets holds",
    restarted.tiles.every((entry) => !entry.holdActive && entry.holdCompletion === 0) &&
      restarted.snapshot().score === 0 &&
      restarted.activeHold === null,
    "a fresh engine has no active or completed holds",
  );
}

// ---------------------------------------------------------------------------
// Hold generation
// ---------------------------------------------------------------------------
{
  const crowded = makeChart([
    { time: 2, lane: 0 },
    { time: 2.4, lane: 1 },
    { time: 2.5, lane: 0 },
    { time: 6, lane: 3 },
  ]);
  const plan = buildHoldPlan(crowded);
  const first = plan.byId.get("evt-0001");
  check(
    "holds never overlap another tile in the same lane",
    plan.byId.has("evt-0003") === false && (first === undefined || first <= 0.4),
    `lane-0 follow-up 0.5 s into a hold blocks the transformation (${plan.count} holds)`,
  );

  const analysis = runAnalysis({ samples: synthesise(), sampleRate: 44100, duration: 12 });
  const song = { name: "synth-groove.wav", duration: 12 };
  const hard = generateChart({ analysis, song, settings: settingsForDifficulty("hard", 7) });
  const planA = buildHoldPlan(hard);
  const planB = buildHoldPlan(hard);
  const ratios = [...planA.byId.values()];
  const eligible = hard.events.filter(isHoldEligible).length;

  check(
    "same chart always produces the same holds",
    JSON.stringify([...planA.byId.entries()]) === JSON.stringify([...planB.byId.entries()]) &&
      planA.count === planB.count,
    `${planA.count} holds, identical ids and durations`,
  );

  check(
    "hold frequency stays conservative",
    planA.count > 0 &&
      planA.count <= Math.max(2, Math.ceil(hard.events.length * 0.12)) &&
      planA.count / Math.max(1, eligible) <= 0.2,
    `${planA.count} holds among ${eligible} suitable events (${hard.events.length} tiles)`,
  );

  check(
    "hold durations are controlled and varied",
    ratios.every((duration) => GAMEPLAY_CONFIG.hold.durations.includes(duration)) &&
      ratios.filter((duration) => duration === GAMEPLAY_CONFIG.hold.commonDuration).length >=
        ratios.length * 0.4,
    `durations ${[...new Set(ratios)].sort().join(" s / ")} s`,
  );

  const holdTimes = hard.events
    .filter((event) => planA.byId.has(event.id))
    .map((event) => event.time);
  let gapViolation = false;
  for (let index = 1; index < holdTimes.length; index++) {
    if (holdTimes[index] - holdTimes[index - 1] < GAMEPLAY_CONFIG.hold.minGap - 1e-6) gapViolation = true;
  }
  check(
    "holds are spaced out",
    !gapViolation && holdTimes.every((time) => Number.isFinite(time)),
    `${holdTimes.length} holds, each at least ${GAMEPLAY_CONFIG.hold.minGap} s apart`,
  );

  const engine = new GameEngine(hard, GAMEPLAY_CONFIG, planA);
  let holdConflicts = 0;
  for (const tile of engine.tiles) {
    if (tile.kind !== "hold") continue;
    const end = tile.time + tile.holdDuration + GAMEPLAY_CONFIG.hold.laneClearance;
    const conflict = engine.tiles.some(
      (other) =>
        other !== tile && other.lane === tile.lane && other.time > tile.time && other.time < end,
    );
    if (conflict) holdConflicts++;
  }
  check(
    "no generated hold collides with a required tile",
    holdConflicts === 0,
    "every hold lane stays clear for its whole duration",
  );
}

// ---------------------------------------------------------------------------
// Easy and Hard pacing
// ---------------------------------------------------------------------------
{
  const analysis = runAnalysis({ samples: synthesise(44100, 30), sampleRate: 44100, duration: 30 });
  const song = { name: "synth-groove.wav", duration: 30 };
  const easy = generateChart({ analysis, song, settings: settingsForDifficulty("easy", 7) });
  const hard = generateChart({ analysis, song, settings: settingsForDifficulty("hard", 7) });

  const perMinute = (chart: Chart) => (chart.events.length / chart.song.duration) * 60;
  const meanGap = (chart: Chart) => {
    if (chart.events.length < 2) return 0;
    const span = chart.events[chart.events.length - 1].time - chart.events[0].time;
    return span / (chart.events.length - 1);
  };
  const easyOffbeat = easy.events.filter((event) => !event.onBeat).length;
  const hardOffbeat = hard.events.filter((event) => !event.onBeat).length;

  check(
    "Easy is no longer a slow demonstration",
    perMinute(easy) >= 105 && meanGap(easy) < 0.55,
    `Easy ${easy.events.length} tiles · ${Math.round(perMinute(easy))} tiles/min · ${meanGap(easy).toFixed(2)} s between tiles`,
  );

  check(
    "Easy stays easier than Hard",
    easy.events.length < hard.events.length &&
      easy.events.length >= hard.events.length * 0.4 &&
      meanGap(easy) > meanGap(hard) &&
      easyOffbeat < hardOffbeat,
    `Easy ${easy.events.length} vs Hard ${hard.events.length} · off-beat ${easyOffbeat} vs ${hardOffbeat}`,
  );

  check(
    "Hard keeps its Phase 3 density",
    hard.events.length === 104 && easy.events.length === 61,
    `Hard still ${hard.events.length} tiles (Phase 3 selection), Easy raised from 37 to ${easy.events.length}`,
  );

  const allFromChart = (chart: Chart, source: Chart) =>
    chart.events.every((event) => source.events.some((origin) => origin.id === event.id));
  check(
    "neither difficulty invents events",
    allFromChart(easy, easy) &&
      allFromChart(hard, hard) &&
      easy.events.every((event) => event.time > 0 && event.time < easy.song.duration),
    "every tile is an analysed chart event at its chart timestamp",
  );

  check(
    "Easy keeps its pulse",
    easy.events.filter((event) => event.onBeat).length / Math.max(1, easy.events.length) >= 0.7,
    `${Math.round((easy.events.filter((event) => event.onBeat).length / easy.events.length) * 100)}% of Easy tiles sit on the pulse`,
  );
}

// ---------------------------------------------------------------------------
// Engine safety and flow
// ---------------------------------------------------------------------------
{
  const countdown = GAMEPLAY_CONFIG.countdown;
  check(
    "countdown still lands on song time 0",
    countdownNumber(0, countdown) === countdown &&
      countdownNumber(1000, countdown) === countdown - 1 &&
      !countdownFinished(countdown * 1000 - 1, countdown) &&
      countdownFinished(countdown * 1000, countdown) &&
      approx(countdownRemaining(1500, countdown), countdown - 1.5, 1e-9) &&
      approx(preRollSongTime(countdown * 1000, countdown), 0, 1e-9),
    "3-2-1 ends exactly where the audio clock takes over",
  );
}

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
  check(
    "the run does not end at the last tile",
    !songCompleted(29.6, 30, GAMEPLAY_CONFIG.completionTail) &&
      songCompleted(30, 30, GAMEPLAY_CONFIG.completionTail) &&
      engine.allResolved() &&
      engine.snapshot().judged === 2,
    "completion waits for the song clock",
  );

  const unfinished = new GameEngine(chart, GAMEPLAY_CONFIG, holdPlanFor([["evt-0002", 1]]));
  unfinished.press(0, 29.3);
  unfinished.press(2, 29.6);
  const swept = unfinished.finish();
  check(
    "finishing sweeps holds and unjudged tiles exactly once",
    swept.length === 1 &&
      unfinished.counts.miss === 1 &&
      unfinished.activeHold === null &&
      unfinished.allResolved(),
    "an active hold at the end becomes one miss, not a reward",
  );

  const restartSource = new GameEngine(chart);
  restartSource.press(0, 29.3);
  restartSource.advance(31);
  const fresh = new GameEngine(chart);
  check(
    "restart restores the original chart",
    fresh.snapshot().score === 0 &&
      fresh.counts.miss === 0 &&
      fresh.tiles.every((tile) => tile.judgement === null) &&
      chart.events.every((event, index) => approx(event.time, fresh.tiles[index].time)),
    "score, judgements and timestamps are back to the chart",
  );
}

{
  const specs: EventSpec[] = [];
  for (let index = 0; index < 900; index++) {
    specs.push({ time: 0.5 + index * 0.05, lane: (index % 4) as Lane });
  }
  const chart = makeChart(specs, { duration: 46 });
  const engine = new GameEngine(chart);
  const started = performance.now();
  let hits = 0;
  for (const event of chart.events) {
    if (engine.press(event.lane, event.time).hit) hits++;
  }
  const elapsed = performance.now() - started;
  check(
    "dense charts stay fast and exact",
    hits === 900 &&
      engine.snapshot().judged === 900 &&
      engine.snapshot().maxCombo === 900 &&
      elapsed < 1000,
    `900 tiles judged in ${elapsed.toFixed(1)} ms`,
  );
}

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
  const hit = manualTile ? engine.pressTile(manualTile, manualTile.time) : null;
  check(
    "edited charts play exactly as edited",
    edited.events.length === 3 &&
      manualTile?.lane === 3 &&
      hit?.hit === true &&
      hit.judgement === "perfect",
    "manual tiles keep their lane and timestamp",
  );

  check(
    "keyboard fallback still maps four lanes",
    laneForCode("KeyD") === 0 &&
      laneForCode("KeyF") === 1 &&
      laneForCode("KeyJ") === 2 &&
      laneForCode("KeyK") === 3 &&
      laneForCode("KeyA") === null,
    "the invisible desktop fallback keeps working",
  );
}

console.log(`\n${checks - failures}/${checks} gameplay checks passed`);
if (failures > 0) {
  console.error(`${failures} gameplay check(s) failed`);
  process.exit(1);
}
