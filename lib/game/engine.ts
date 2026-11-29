import type { Chart, Lane } from "@/lib/chart/types";
import {
  classifyOffset,
  GAMEPLAY_CONFIG,
  maxPointsFor,
  type GameplayConfig,
} from "./config";
import type { HoldPlan } from "./holds";
import type {
  GameCounts,
  GameSnapshot,
  GameTile,
  HitJudgement,
  HoldOutcome,
  Judgement,
  PressResult,
} from "./types";

/** Seconds after its target at which a tile's whole body has left the field. */
export type ExitDelay = (tile: GameTile) => number;

/**
 * Deterministic four-lane gameplay state for one chart.
 *
 * The engine is time-source agnostic: the UI feeds it the audio clock through
 * `tick(songTime)`. Tile positions are never stored or integrated here, so
 * pausing, resuming or seeking cannot desynchronise anything.
 *
 * The chart is copied on construction; restarting means creating a new engine
 * from the same chart, which restores every timestamp and lane.
 *
 * Hold notes: a press opens a hold and it resolves when either the song clock
 * reaches its end (success) or the player lifts off (partial / failure). Hold
 * progress is always derived from song time, never from frames.
 */
export class GameEngine {
  readonly chart: Chart;
  readonly config: GameplayConfig;
  readonly tiles: GameTile[];
  readonly counts: GameCounts = { perfect: 0, good: 0, early: 0, late: 0, miss: 0 };

  score = 0;
  combo = 0;
  maxCombo = 0;
  /** Last song time fed to the engine, in seconds. */
  songTime = 0;
  holdsCompleted = 0;

  private judgedPotential = 0;
  private earnedFromJudged = 0;
  private readonly laneTiles: number[][] = [[], [], [], []];
  private readonly laneCursor: number[] = [0, 0, 0, 0];
  private readonly activeHolds: GameTile[] = [];
  private cursor = 0;
  /**
   * How long a tile stays visible past its target on the current board.
   * The UI supplies this from the board geometry; without it the engine falls
   * back to the graded late window.
   */
  private exitDelayFn: ExitDelay = () => this.config.timing.late;

  constructor(
    chart: Chart,
    config: GameplayConfig = GAMEPLAY_CONFIG,
    holdPlan: HoldPlan | null = null,
  ) {
    this.chart = chart;
    this.config = config;
    this.tiles = chart.events
      .map((event, index) => ({
        index,
        id: event.id,
        time: event.time,
        lane: event.lane,
        kind: (holdPlan?.byId.has(event.id) ? "hold" : "tap") as GameTile["kind"],
        holdDuration: holdPlan?.byId.get(event.id) ?? 0,
        judgement: null,
        hitOffset: null,
        points: 0,
        pressJudgement: null,
        holdStart: null,
        holdCompletion: 0,
        holdActive: false,
      }))
      .sort((a, b) => a.time - b.time || a.lane - b.lane)
      .map((tile, index) => ({ ...tile, index }));

    this.tiles.forEach((tile, index) => {
      this.laneTiles[tile.lane].push(index);
    });
  }

  get total(): number {
    return this.tiles.length;
  }

  get judged(): number {
    return (
      this.counts.perfect +
      this.counts.good +
      this.counts.early +
      this.counts.late +
      this.counts.miss
    );
  }

  get holdTotal(): number {
    return this.tiles.reduce((count, tile) => count + (tile.kind === "hold" ? 1 : 0), 0);
  }

  get activeHold(): GameTile | null {
    return this.activeHolds.length > 0 ? this.activeHolds[0] : null;
  }

  allResolved(): boolean {
    return this.judged >= this.tiles.length;
  }

  /**
   * Tell the engine how long tiles stay visible after their target on the
   * current board, so a visible tile is never judged a miss and can still be
   * hit. The renderer and the engine therefore agree exactly.
   */
  setExitDelay(fn: ExitDelay | null): void {
    this.exitDelayFn = fn ?? (() => this.config.timing.late);
  }

  /** Seconds after `tile.time` at which the whole tile has left the field. */
  lateAllowance(tile: GameTile): number {
    const exit = this.exitDelayFn(tile);
    return Math.max(
      this.config.timing.late,
      Number.isFinite(exit) ? exit : this.config.timing.late,
    );
  }

  /**
   * Grade a press on a tile at a given song time, or null when the press must
   * be ignored. Inside the graded windows the usual grades apply; once those
   * close the tile is still playable while any of its body remains on screen,
   * and those hits always grade Late.
   */
  gradeFor(tile: GameTile, atTime: number): HitJudgement | null {
    if (!Number.isFinite(atTime)) return null;
    const offset = atTime - tile.time;
    const graded = classifyOffset(offset, this.config.timing);
    if (graded) return graded;
    if (offset > this.config.timing.late && offset <= this.lateAllowance(tile)) return "late";
    return null;
  }

  /**
   * Advance the clock. Expires tiles whose whole body has left the playfield
   * (miss) and completes holds whose end has been reached while the player is
   * still holding.
   */
  tick(songTime: number): { missed: GameTile[]; completed: GameTile[] } {
    const missed: GameTile[] = [];
    const completed: GameTile[] = [];
    if (!Number.isFinite(songTime)) return { missed, completed };
    this.songTime = songTime;

    for (let index = this.activeHolds.length - 1; index >= 0; index--) {
      const tile = this.activeHolds[index];
      const holdEnd = this.holdEnd(tile);
      const span = Math.max(0.001, holdEnd - (tile.holdStart ?? tile.time));
      tile.holdCompletion = clamp01((songTime - (tile.holdStart ?? tile.time)) / span);
      if (songTime >= holdEnd - 1e-6) {
        this.activeHolds.splice(index, 1);
        this.resolveHold(tile, 1);
        completed.push(tile);
      }
    }

    // A tile is only a miss once its entire body has left the bottom of the
    // playfield, which is later than the graded window closes. The scan starts
    // at the first unresolved tile and stops at the first tile whose target is
    // still in the future, so the work per frame stays small.
    let index = this.cursor;
    while (index < this.tiles.length) {
      const tile = this.tiles[index];
      if (tile.time > songTime) break;
      if (!tile.judgement && !tile.holdActive && songTime >= tile.time + this.lateAllowance(tile) - 1e-6) {
        this.registerMiss(tile);
        missed.push(tile);
      }
      index++;
    }
    while (this.cursor < this.tiles.length && this.tiles[this.cursor].judgement) {
      this.cursor++;
    }
    return { missed, completed };
  }

  /** Backwards-compatible wrapper returning only the newly missed tiles. */
  advance(songTime: number): GameTile[] {
    return this.tick(songTime).missed;
  }

  /**
   * Hit the given tile directly (tap, click or touch on the tile itself).
   * The tile must be inside its timing window; the tap position is validated
   * by the caller against the tile's drawn rect.
   */
  pressTile(tile: GameTile, atTime: number): PressResult {
    const refused = (missed: GameTile[], completed: GameTile[]): PressResult => ({
      hit: false,
      judgement: null,
      tile: null,
      offset: null,
      holdStarted: false,
      missed,
      completed,
    });

    if (!Number.isFinite(atTime)) return refused([], []);
    const { missed, completed } = this.tick(atTime);
    if (tile.judgement || tile.holdActive) return refused(missed, completed);

    const offset = atTime - tile.time;
    const judgement = this.gradeFor(tile, atTime);
    if (!judgement) return refused(missed, completed);

    // A hold grabbed late needs enough of itself left to actually hold.
    if (tile.kind === "hold") {
      const remaining = this.holdEnd(tile) - atTime;
      if (remaining < tile.holdDuration * this.config.hold.minGrabRemaining) {
        return refused(missed, completed);
      }
    }

    tile.hitOffset = offset;
    tile.pressJudgement = judgement;

    if (tile.kind === "hold") {
      tile.holdStart = atTime;
      tile.holdCompletion = 0;
      tile.holdActive = true;
      this.activeHolds.push(tile);
      return {
        hit: true,
        judgement,
        tile,
        offset,
        holdStarted: true,
        missed,
        completed,
      };
    }

    tile.judgement = judgement;
    tile.points = this.config.scores[judgement];
    this.applyScore(judgement, tile.points, maxPointsFor("tap", this.config));
    return {
      hit: true,
      judgement,
      tile,
      offset,
      holdStarted: false,
      missed,
      completed,
    };
  }

  /**
   * Optional desktop fallback: press the nearest playable tile in a lane.
   * Used only by the keyboard mapping; the primary input is tapping a tile.
   */
  press(lane: Lane, atTime: number): PressResult {
    if (!Number.isFinite(atTime)) {
      return {
        hit: false,
        judgement: null,
        tile: null,
        offset: null,
        holdStarted: false,
        missed: [],
        completed: [],
      };
    }
    const candidate = this.playableInLane(lane, atTime);
    if (!candidate) {
      const { missed, completed } = this.tick(atTime);
      return {
        hit: false,
        judgement: null,
        tile: null,
        offset: null,
        holdStarted: false,
        missed,
        completed,
      };
    }
    return this.pressTile(candidate, atTime);
  }

  /** Release a hold: completed when the clock reached its end, partial otherwise. */
  release(tile: GameTile, atTime: number): HoldOutcome | null {
    if (!tile.holdActive) return null;
    const index = this.activeHolds.indexOf(tile);
    if (index >= 0) this.activeHolds.splice(index, 1);

    const holdEnd = this.holdEnd(tile);
    const span = Math.max(0.001, holdEnd - (tile.holdStart ?? tile.time));
    const completion = clamp01((atTime - (tile.holdStart ?? tile.time)) / span);
    this.resolveHold(tile, completion);
    return {
      tile,
      completion,
      points: tile.points,
      completed: completion >= 1 - 1e-6,
      judgement: tile.judgement ?? "miss",
    };
  }

  /** Nearest tile in a lane that could be pressed at this time. */
  playableInLane(lane: Lane, atTime: number): GameTile | null {
    const list = this.laneTiles[lane];
    let cursor = this.laneCursor[lane];
    while (cursor < list.length && this.tiles[list[cursor]].judgement) cursor++;
    this.laneCursor[lane] = cursor;

    let best: GameTile | null = null;
    let bestDistance = Infinity;
    for (let k = cursor; k < list.length && k < cursor + 8; k++) {
      const tile = this.tiles[list[k]];
      if (tile.judgement || tile.holdActive) continue;
      const offset = atTime - tile.time;
      if (offset < -this.config.timing.early) break;
      if (offset > this.lateAllowance(tile)) continue;
      const judgement = this.gradeFor(tile, atTime);
      if (!judgement) continue;
      const distance = Math.abs(offset);
      if (distance < bestDistance) {
        best = tile;
        bestDistance = distance;
      }
    }
    return best;
  }

  /** Mark everything still unresolved as missed (song ended or run aborted). */
  finish(): GameTile[] {
    const newlyMissed: GameTile[] = [];
    for (const tile of [...this.activeHolds]) {
      this.release(tile, this.songTime < this.holdEnd(tile) ? this.songTime : this.holdEnd(tile));
      if (tile.judgement === "miss") newlyMissed.push(tile);
    }
    this.activeHolds.length = 0;
    for (const tile of this.tiles) {
      if (!tile.judgement) {
        this.registerMiss(tile);
        newlyMissed.push(tile);
      }
    }
    this.cursor = this.tiles.length;
    this.laneCursor.fill(0);
    return newlyMissed;
  }

  snapshot(): GameSnapshot {
    const judged = this.judged;
    return {
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      accuracy:
        judged === 0 || this.judgedPotential === 0
          ? 1
          : clamp01(this.earnedFromJudged / this.judgedPotential),
      judged,
      total: this.total,
      holds: this.holdTotal,
      holdsCompleted: this.holdsCompleted,
      earnedPoints: Math.max(0, this.score),
      maxPoints: this.tiles.reduce(
        (sum, tile) => sum + maxPointsFor(tile.kind, this.config),
        0,
      ),
    };
  }

  /** Tiles inside a time window, in chart order. */
  tilesBetween(fromTime: number, toTime: number): GameTile[] {
    const start = this.firstIndexAtOrAfter(fromTime);
    const visible: GameTile[] = [];
    for (let index = start; index < this.tiles.length; index++) {
      const tile = this.tiles[index];
      if (tile.time > toTime) break;
      visible.push(tile);
    }
    return visible;
  }

  /** Song time at which a hold ends (its target time plus its duration). */
  holdEnd(tile: GameTile): number {
    return tile.time + Math.max(0.05, tile.holdDuration);
  }

  private firstIndexAtOrAfter(time: number): number {
    let low = 0;
    let high = this.tiles.length;
    while (low < high) {
      const mid = (low + high) >> 1;
      if (this.tiles[mid].time < time) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  private applyScore(judgement: Judgement, points: number, potential: number): void {
    const awarded = Math.max(0, Math.round(points));
    this.earnedFromJudged += awarded;
    this.judgedPotential += potential;
    this.score += awarded;
    if (judgement === "miss") {
      this.counts.miss++;
      this.combo = 0;
      return;
    }
    this.counts[judgement]++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
  }

  /**
   * Finish a hold. The press grade is kept when the hold was completed; a
   * partial hold keeps the grade but loses hold-bonus points, and a hold that
   * was dropped almost immediately counts as a miss and breaks the combo.
   */
  private resolveHold(tile: GameTile, completion: number): void {
    tile.holdActive = false;
    tile.holdCompletion = clamp01(completion);
    const press = (tile.pressJudgement ?? "good") as HitJudgement;
    const base = this.config.scores[press];
    const potential = maxPointsFor("hold", this.config);

    if (tile.holdCompletion < this.config.hold.minCompletion) {
      const partial = Math.round(base * 0.25);
      tile.judgement = "miss";
      tile.points = partial;
      this.applyScore("miss", partial, potential);
      return;
    }

    const factor = tile.holdCompletion >= this.config.hold.fullCompletion ? 1 : 0.55;
    const bonus = Math.round(this.config.hold.bonus * factor * tile.holdCompletion);
    tile.judgement = press;
    tile.points = base + bonus;
    this.applyScore(press, base + bonus, potential);
    if (tile.holdCompletion >= this.config.hold.fullCompletion) this.holdsCompleted += 1;
  }

  private registerMiss(tile: GameTile): void {
    tile.judgement = "miss";
    tile.hitOffset = null;
    tile.holdActive = false;
    tile.points = 0;
    this.applyScore("miss", 0, maxPointsFor(tile.kind, this.config));
  }
}

export function emptySnapshot(): GameSnapshot {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    counts: { perfect: 0, good: 0, early: 0, late: 0, miss: 0 },
    accuracy: 1,
    judged: 0,
    total: 0,
    holds: 0,
    holdsCompleted: 0,
    earnedPoints: 0,
    maxPoints: 0,
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

