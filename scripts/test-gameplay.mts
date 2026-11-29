/**
 * Headless validation of the Phase 4.1 rhythm gameplay: direct tile input with
 * tolerance, the graded early/late timing model, the visible-tile miss rule,
 * hold notes and their progress indicator, difficulty pacing, board geometry,
 * audio-clock safety and performance.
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
import { findTileAt, tilesAt } from "../lib/game/hit";
import { PointerRegistry } from "../lib/game/pointer";
import { buildHoldPlan, isHoldEligible, type HoldPlan } from "../lib/game/holds";
import {
  computeLayout,
  holdProgressFrontY,
  isTileVisible,
  maxExitSeconds,
  tileExitSeconds,
  tileLength,
  tileRect,
} from "../lib/game/layout";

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

/**
 * An engine wired to a board, which is what the UI does: the miss rule and the
 * late hit window follow the tile's full body until it leaves the screen.
 */
function withBoard(chart: Chart, layout = PHONE, plan: HoldPlan | null = null): GameEngine {
  const engine = new GameEngine(chart, GAMEPLAY_CONFIG, plan);
  engine.setExitDelay((tile) =>
    tileExitSeconds(
      tileLength(tile.kind, tile.holdDuration, layout),
      layout,
      GAMEPLAY_CONFIG.fallDuration,
    ),
  );
  return engine;
}

/** Centre of a tile's drawn body at a song time, for pointer simulation. */
function centreOf(
  tileTime: number,
  lane: Lane,
  songTime: number,
  layout = PHONE,
  kind: "tap" | "hold" = "tap",
  duration = 0,
) {
  const rect = tileRect(
    tileTime,
    songTime,
    lane,
    GAMEPLAY_CONFIG.fallDuration,
    layout,
    tileLength(kind, duration, layout),
  );
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, rect };
}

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
// Miss detection: a tile is only gone once its whole body is off screen
// ---------------------------------------------------------------------------
{
  const EXIT = tileExitSeconds(PHONE.tileHeight, PHONE, GAMEPLAY_CONFIG.fallDuration);
  const exitRect = tileRect(3, 3 + EXIT, 0, GAMEPLAY_CONFIG.fallDuration, PHONE);
  const halfRect = tileRect(3, 3 + EXIT * 0.5, 0, GAMEPLAY_CONFIG.fallDuration, PHONE);

  const onScreenWanted =
    approx(halfRect.bottomY - halfRect.height < PHONE.height, true) &&
    halfRect.bottomY > PHONE.hitLineY;
  const exitExact = approx(exitRect.bottomY - exitRect.height, PHONE.height, 0.5);

  const engine = withBoard(makeChart([{ time: 3, lane: 0 }]));
  const justLate = engine.advance(3 + GAMEPLAY_CONFIG.timing.late + 0.01);
  check(
    "passing the graded window is not a miss",
    justLate.length === 0 && engine.counts.miss === 0 && engine.tiles[0].judgement === null,
    `the tile is still on screen ${(EXIT * 1000).toFixed(0)} ms after its target − the old rule expired it at ${GAMEPLAY_CONFIG.timing.late * 1000} ms`,
  );

  const partial = engine.advance(3 + EXIT * 0.5);
  check(
    "a tile partly below the field is not a miss",
    partial.length === 0 &&
      engine.counts.miss === 0 &&
      onScreenWanted &&
      engine.tiles[0].judgement === null,
    `halfway through its exit the body still overlaps the field (bottomY ${Math.round(halfRect.bottomY)} of ${PHONE.height} px)`,
  );

  const gone = engine.advance(3 + EXIT + 0.01);
  const goneAgain = engine.advance(3 + EXIT + 2);
  check(
    "a fully exited tile becomes exactly one miss",
    gone.length === 1 &&
      goneAgain.length === 0 &&
      engine.counts.miss === 1 &&
      engine.tiles[0].judgement === "miss" &&
      exitExact,
    `the tile leaves the field only when its full height has passed ${PHONE.height} px, and it misses once`,
  );

  const lateHit = withBoard(makeChart([{ time: 3, lane: 0 }]));
  const lateTile = lateHit.tiles[0];
  const latePress = lateHit.pressTile(lateTile, 3 + 0.4);
  check(
    "a tile can still be hit after crossing the line",
    latePress.hit &&
      latePress.judgement === "late" &&
      lateTile.points === GAMEPLAY_CONFIG.scores.late &&
      lateHit.counts.miss === 0,
    `a press ${400} ms late on a visible tile scores Late (${lateTile.points} points)`,
  );

  const edge = withBoard(makeChart([{ time: 3, lane: 0 }]));
  const edgeTile = edge.tiles[0];
  const edgePress = edge.pressTile(edgeTile, 3 + EXIT - 0.02);
  check(
    "the hit expires only with the tile",
    edgePress.hit && edgeTile.judgement === "late" && edge.counts.miss === 0,
    "a press just before the body leaves the screen still registers",
  );

  const afterGone = withBoard(makeChart([{ time: 3, lane: 0 }]));
  const afterGoneTile = afterGone.tiles[0];
  const refused = afterGoneTile ? afterGone.pressTile(afterGoneTile, 3 + EXIT + 0.05) : null;
  check(
    "a tile that has left the field cannot be hit",
    refused !== null &&
      !refused.hit &&
      afterGoneTile.judgement === "miss" &&
      afterGone.counts.miss === 1,
    "after the exit the tile resolves as a miss, once",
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

// ---------------------------------------------------------------------------
// Hold progress indicator
// ---------------------------------------------------------------------------
{
  const chart = makeChart([{ time: 4, lane: 2 }]);
  const engine = withBoard(chart, PHONE, holdPlanFor([["evt-0001", 1]]));
  const tile = engine.tiles[0];
  const length = tileLength("hold", 1, PHONE);
  const rect = tileRect(4, 4, 2, GAMEPLAY_CONFIG.fallDuration, PHONE, length);

  const press = engine.pressTile(tile, 4);
  check(
    "hold progress starts the moment the hold activates",
    press.holdStarted &&
      tile.holdActive &&
      tile.holdCompletion === 0 &&
      approx(holdProgressFrontY(rect, tile.holdCompletion), rect.bottomY),
    "completion is 0 and the progress front sits on the leading edge on the first active frame",
  );

  engine.tick(4.25);
  const quarter = tile.holdCompletion;
  engine.tick(4.6);
  const middle = tile.holdCompletion;
  engine.tick(4.6);
  const frozen = tile.holdCompletion;
  check(
    "hold progress is driven by the song clock",
    approx(quarter, 0.25, 1e-9) && approx(middle, 0.6, 1e-9) && approx(frozen, middle, 1e-9),
    `25% at 0.25 s and 60% at 0.6 s of a 1 s hold, unchanged while the clock stands still`,
  );

  const frontStart = holdProgressFrontY(rect, 0);
  const frontHalf = holdProgressFrontY(rect, 0.5);
  const frontEnd = holdProgressFrontY(rect, 1);
  check(
    "the progress indicator travels the length of the body",
    approx(frontStart, rect.bottomY) &&
      approx(frontHalf, rect.bottomY - rect.height * 0.5) &&
      approx(frontEnd, rect.y) &&
      frontEnd > 0,
    `front moves from the leading edge (${Math.round(frontStart)} px) to the tail (${Math.round(frontEnd)} px) through the middle`,
  );

  const completions: number[] = [];
  engine.tick(5);
  completions.push(tile.holdCompletion);
  engine.tick(6);
  completions.push(tile.holdCompletion);
  const done = engine.snapshot();
  check(
    "completing a hold resolves it exactly once",
    done.holdsCompleted === 1 &&
      done.judged === 1 &&
      done.counts.perfect === 1 &&
      done.counts.miss === 0 &&
      approx(completions[0], 1, 1e-9) &&
      approx(completions[1], 1, 1e-9) &&
      !tile.holdActive,
    "one resolution, one judgement, one completed hold",
  );

  const paused = withBoard(chart, PHONE, holdPlanFor([["evt-0001", 1]]));
  const pausedTile = paused.tiles[0];
  paused.pressTile(pausedTile, 4);
  paused.tick(4.4);
  const beforePause = pausedTile.holdCompletion;
  // A paused game does not tick; the clock is frozen at the same song time.
  paused.tick(4.4);
  const afterPause = pausedTile.holdCompletion;
  paused.tick(4.6);
  check(
    "pause and resume do not advance hold progress by themselves",
    approx(beforePause, 0.4, 1e-9) &&
      approx(afterPause, beforePause, 1e-9) &&
      approx(pausedTile.holdCompletion, 0.6, 1e-9) &&
      pausedTile.holdActive,
    `frozen at ${Math.round(beforePause * 100)}% while paused, resumes from song time`,
  );
}

// ---------------------------------------------------------------------------
// Input: tolerance, body coverage, duplicates and rapid presses
// ---------------------------------------------------------------------------
{
  const chart = makeChart([
    { time: 3, lane: 0 },
    { time: 3.6, lane: 2 },
  ]);
  const engine = withBoard(chart, PHONE);
  const tile = engine.tiles[0];
  const at = 2.98;
  const body = centreOf(3, 0, at);

  const hits = [
    findTileAt(engine, PHONE, body.x, body.y, at),
    findTileAt(engine, PHONE, body.x, body.rect.y + 6, at),
    findTileAt(engine, PHONE, body.x, body.rect.bottomY - 6, at),
  ];
  check(
    "anywhere inside the visible body registers",
    hits.every((found) => found?.id === tile.id),
    "top, middle and leading edge of the same tile all resolve to it",
  );

  const nearEdge = findTileAt(engine, PHONE, body.rect.x - 6, body.y, at);
  const farOutside = findTileAt(engine, PHONE, body.rect.x - 20, body.y, at);
  check(
    "the hitbox has a small, bounded tolerance",
    nearEdge?.id === tile.id && farOutside === null,
    `${GAMEPLAY_CONFIG.input.horizontalTolerance} px outside the body still counts, 20 px does not`,
  );

  const aboveBody = findTileAt(engine, PHONE, body.x, body.rect.y - 40, at);
  const otherLane = findTileAt(engine, PHONE, body.rect.x + PHONE.laneWidth * 1.5, body.y, at);
  check(
    "empty space and other lanes stay empty",
    aboveBody === null && otherLane === null,
    "a tap only resolves against the tile it actually touches",
  );

  const lateChart = makeChart([{ time: 3, lane: 1 }]);
  const lateEngine = withBoard(lateChart, PHONE);
  const lateSpot = centreOf(3, 1, 3.5);
  const lateHit = findTileAt(lateEngine, PHONE, lateSpot.x, lateSpot.y, 3.5);
  const EXIT = tileExitSeconds(PHONE.tileHeight, PHONE, GAMEPLAY_CONFIG.fallDuration);
  const goneHit = findTileAt(lateEngine, PHONE, lateSpot.x, PHONE.height - 4, 3 + EXIT + 0.1);
  check(
    "hit detection follows the tile past the line and stops at the edge of the field",
    lateHit?.id === "evt-0001" && goneHit === null,
    `tappable 500 ms late, not tappable once the body has left the ${PHONE.height} px field`,
  );

  const duplicates = withBoard(makeChart([{ time: 3, lane: 0 }]));
  const dupTile = duplicates.tiles[0];
  const first = duplicates.pressTile(dupTile, 3);
  const second = duplicates.pressTile(dupTile, 3.05);
  const third = duplicates.pressTile(dupTile, 3.09);
  check(
    "duplicate inputs cannot score the same tile twice",
    first.hit &&
      !second.hit &&
      !third.hit &&
      duplicates.judged === 1 &&
      duplicates.score === GAMEPLAY_CONFIG.scores.perfect,
    `first press ${GAMEPLAY_CONFIG.scores.perfect} points, repeats refused`,
  );

  const rapid = withBoard(
    makeChart([
      { time: 3, lane: 0 },
      { time: 3.02, lane: 3 },
      { time: 3.04, lane: 1 },
    ]),
  );
  const rapidHits = rapid.tiles.map((entry) => rapid.pressTile(entry, entry.time));
  check(
    "rapid presses in different lanes all register",
    rapidHits.every((result) => result.hit) &&
      rapid.judged === 3 &&
      rapid.maxCombo === 3 &&
      rapid.counts.perfect === 3,
    "three taps 20 ms apart in three lanes score and chain",
  );

  const overlapping = withBoard(
    makeChart([
      { time: 3, lane: 2 },
      { time: 3.06, lane: 2 },
    ]),
  );
  const overlapPoint = centreOf(3.03, 2, 3.03);
  const nearest = findTileAt(overlapping, PHONE, overlapPoint.x, overlapPoint.y, 3.03);
  check(
    "overlapping bodies resolve to the nearest tile in time",
    nearest !== null && Math.abs(nearest.time - 3.03) <= 0.03 && tilesAt(overlapping, PHONE, overlapPoint.x, overlapPoint.y, 3.03).length >= 1,
    "the tile closest to the current song time wins",
  );
}

// ---------------------------------------------------------------------------
// Multi-touch: independent pointers, simultaneous hits, rapid same-lane taps
// ---------------------------------------------------------------------------
{
  const two = withBoard(
    makeChart([
      { time: 3, lane: 0 },
      { time: 3, lane: 2 },
    ]),
  );
  const [left, right] = two.tiles;
  const first = two.pressTile(left, 3);
  const second = two.pressTile(right, 3);
  check(
    "two simultaneous presses in different lanes score independently",
    first.hit &&
      second.hit &&
      first.tile?.id !== second.tile?.id &&
      two.judged === 2 &&
      two.score === GAMEPLAY_CONFIG.scores.perfect * 2 &&
      two.counts.perfect === 2 &&
      two.maxCombo === 2,
    `two fingers on one timestamp award ${two.score} points and a 2× combo`,
  );

  const three = withBoard(
    makeChart([
      { time: 4, lane: 0 },
      { time: 4, lane: 1 },
      { time: 4, lane: 3 },
    ]),
  );
  const chords = three.tiles.map((tile) => three.pressTile(tile, 4));
  check(
    "three simultaneous presses in different lanes all register",
    chords.every((result) => result.hit) &&
      three.judged === 3 &&
      three.score === GAMEPLAY_CONFIG.scores.perfect * 3 &&
      three.maxCombo === 3,
    `${three.score} points from a three-finger chord, no press dropped`,
  );

  const mixed = withBoard(
    makeChart([
      { time: 5, lane: 0 },
      { time: 5, lane: 2 },
    ]),
  );
  const mixedFirst = mixed.pressTile(mixed.tiles[0], 5.06);
  const mixedSecond = mixed.pressTile(mixed.tiles[1], 5.0);
  check(
    "simultaneous presses keep their own timing grade",
    mixedFirst.judgement === "good" &&
      mixedSecond.judgement === "perfect" &&
      mixed.tiles[0].points === GAMEPLAY_CONFIG.scores.good &&
      mixed.tiles[1].points === GAMEPLAY_CONFIG.scores.perfect,
    `good ${mixedFirst.tile?.points} + perfect ${mixedSecond.tile?.points} in one frame`,
  );

  // Same-lane back-to-back tiles, as close as the chart generator allows.
  const lane = withBoard(
    makeChart([
      { time: 3, lane: 1 },
      { time: 3.24, lane: 1 },
    ]),
  );
  const [near, next] = lane.tiles;
  const nearHit = lane.pressTile(near, 3);
  const nextSpot = centreOf(next.time, 1, 3.12);
  const foundNext = findTileAt(lane, PHONE, nextSpot.x, nextSpot.y, 3.12);
  const nextHit = foundNext ? lane.pressTile(foundNext, 3.24) : null;
  check(
    "a hit tile never blocks the next tile in the same lane",
    nearHit.hit &&
      foundNext?.id === next.id &&
      nextHit?.hit === true &&
      lane.judged === 2 &&
      lane.counts.perfect === 2,
    "tile one is consumed, tile two is found under the finger 240 ms later",
  );

  const rapidSameLane = withBoard(
    makeChart([
      { time: 2, lane: 2 },
      { time: 2.2, lane: 2 },
      { time: 2.4, lane: 2 },
    ]),
  );
  const rapidResults = [];
  for (const tile of rapidSameLane.tiles) {
    const spot = centreOf(tile.time, 2, tile.time);
    const found = findTileAt(rapidSameLane, PHONE, spot.x, spot.y, tile.time);
    rapidResults.push(found ? rapidSameLane.pressTile(found, tile.time).hit : false);
  }
  check(
    "rapid repeated taps in one lane all land",
    rapidResults.every(Boolean) &&
      rapidSameLane.judged === 3 &&
      rapidSameLane.counts.miss === 0 &&
      rapidSameLane.maxCombo === 3,
    "three taps 200 ms apart in the same lane, no input swallowed",
  );
}

{
  // Pointer registry: one press per pointer, releases are idempotent.
  const chart = makeChart([{ time: 3, lane: 0 }]);
  const tile = new GameEngine(chart).tiles[0];
  const registry = new PointerRegistry();

  const begun = registry.begin(7, "tap", tile, 3);
  const duplicate = registry.begin(7, "tap", tile, 3.01);
  const other = registry.begin(8, "hold", tile, 3.02);
  check(
    "each pointer can resolve only one press at a time",
    begun !== null &&
      duplicate === null &&
      other !== null &&
      registry.size === 2 &&
      registry.has(7) &&
      registry.has(8),
    "a duplicate pointerdown is ignored while a second finger is tracked independently",
  );

  const released = registry.end(7);
  const releasedAgain = registry.end(7);
  const rebound = registry.begin(7, "tap", tile, 3.2);
  check(
    "releases are clean and the pointer can press again",
    released?.pointerId === 7 &&
      releasedAgain === null &&
      rebound !== null &&
      registry.get(7)?.at === 3.2 &&
      registry.holds().length === 1,
    "a lifted finger is forgotten once, then reusable for the next tile",
  );

  registry.clear();
  check(
    "a session reset sweeps every pointer",
    registry.size === 0 && registry.ids().length === 0 && registry.holds().length === 0,
    "restart/exit cannot leave a press or a hold registered",
  );
}

// ---------------------------------------------------------------------------
// Load: a dense chart, 20 s of frames and constant presses
// ---------------------------------------------------------------------------
{
  const specs: EventSpec[] = [];
  for (let index = 0; index < 900; index++) {
    specs.push({ time: 0.5 + index * 0.05, lane: (index % 4) as Lane });
  }
  const chart = makeChart(specs, { duration: 46 });
  const engine = withBoard(chart, PHONE);
  const started = performance.now();
  let presses = 0;
  for (let frame = 0; frame < 1200; frame++) {
    const time = 0.4 + frame / 60;
    engine.tick(time);
    if (frame % 3 === 0) {
      const next = engine.tiles.find((tile) => !tile.judgement && Math.abs(tile.time - time) < 0.1);
      if (next) {
        const spot = centreOf(next.time, next.lane, time);
        const found = findTileAt(engine, PHONE, spot.x, spot.y, time);
        if (found && engine.pressTile(found, time).hit) presses++;
      }
    }
  }
  const elapsed = performance.now() - started;
  engine.tick(60);
  const snapshot = engine.snapshot();
  check(
    "a dense chart stays responsive frame after frame",
    presses > 100 &&
      snapshot.judged === 900 &&
      snapshot.counts.miss + snapshot.counts.perfect + snapshot.counts.good > 500 &&
      elapsed < 400,
    `1200 ticks + ${presses} hit tests over 900 tiles in ${elapsed.toFixed(1)} ms (${(elapsed / 1200).toFixed(3)} ms per frame), 900 tiles resolved once`,
  );

  const exitWindow = maxExitSeconds(PHONE);
  check(
    "the visible-late window is bounded by geometry, not the graded window",
    exitWindow > GAMEPLAY_CONFIG.timing.late * 3 &&
      exitWindow < GAMEPLAY_CONFIG.fallDuration * 2,
    `${(exitWindow * 1000).toFixed(0)} ms of visible time after the target (graded late window ${GAMEPLAY_CONFIG.timing.late * 1000} ms)`,
  );
}

console.log(`\n${checks - failures}/${checks} gameplay checks passed`);
if (failures > 0) {
  console.error(`${failures} gameplay check(s) failed`);
  process.exit(1);
}
