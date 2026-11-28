import type { Chart, Lane } from "@/lib/chart/types";
import { GAMEPLAY_CONFIG, type GameplayConfig } from "./config";
import type {
  GameCounts,
  GameSnapshot,
  GameTile,
  Judgement,
  PressResult,
} from "./types";

/**
 * Deterministic four-lane gameplay state for one chart.
 *
 * The engine is time-source agnostic: the UI feeds it the audio clock through
 * `advance(songTime)`. Tile positions are never stored or integrated here, so
 * pausing, resuming or seeking cannot desynchronise anything.
 *
 * The chart is copied on construction; restarting means creating a new engine
 * from the same chart, which restores every timestamp and lane.
 */
export class GameEngine {
  readonly chart: Chart;
  readonly config: GameplayConfig;
  readonly tiles: GameTile[];
  readonly counts: GameCounts = { perfect: 0, good: 0, miss: 0 };

  score = 0;
  combo = 0;
  maxCombo = 0;
  /** Last song time fed to advance/press, in seconds. */
  songTime = 0;

  private readonly laneTiles: number[][] = [[], [], [], []];
  private readonly laneCursor: number[] = [0, 0, 0, 0];
  private cursor = 0;

  constructor(chart: Chart, config: GameplayConfig = GAMEPLAY_CONFIG) {
    this.chart = chart;
    this.config = config;
    this.tiles = chart.events
      .map((event, index) => ({
        index,
        id: event.id,
        time: event.time,
        lane: event.lane,
        judgement: null,
        hitOffset: null,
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
    return this.counts.perfect + this.counts.good + this.counts.miss;
  }

  allResolved(): boolean {
    return this.judged >= this.tiles.length;
  }

  /**
   * Register every tile whose Good window has fully elapsed as a miss.
   * Returns the tiles newly judged, so the UI can flash them.
   */
  advance(songTime: number): GameTile[] {
    if (!Number.isFinite(songTime)) return [];
    this.songTime = songTime;
    const missed: GameTile[] = [];
    const deadline = songTime - this.config.goodWindow;

    while (this.cursor < this.tiles.length) {
      const tile = this.tiles[this.cursor];
      if (tile.judgement) {
        this.cursor++;
        continue;
      }
      if (tile.time < deadline) {
        this.registerMiss(tile);
        missed.push(tile);
        this.cursor++;
        continue;
      }
      break;
    }
    return missed;
  }

  /**
   * Handle one lane press at a song time. Only the nearest unjudged tile in
   * that lane inside the Good window can be hit; everything else is refused.
   */
  press(lane: Lane, atTime: number): PressResult {
    if (!Number.isFinite(atTime)) {
      return { hit: false, judgement: null, tile: null, offset: null, missed: [] };
    }
    this.songTime = atTime;
    // Tiles that already fell past the window are misses, even if this press
    // arrives before the next animation frame.
    const missed = this.advance(atTime);
    const laneList = this.laneTiles[lane];
    if (laneList.length === 0) {
      return { hit: false, judgement: null, tile: null, offset: null, missed };
    }

    let cursor = this.laneCursor[lane];
    while (cursor < laneList.length && this.tiles[laneList[cursor]].judgement) cursor++;
    this.laneCursor[lane] = cursor;

    let best: GameTile | null = null;
    let bestDistance = Infinity;
    for (let k = cursor; k < laneList.length && k < cursor + 6; k++) {
      const tile = laneList[k] === undefined ? null : this.tiles[laneList[k]];
      if (!tile) break;
      if (tile.judgement) continue;
      const delta = atTime - tile.time;
      if (delta < -this.config.goodWindow) break;
      const distance = Math.abs(delta);
      if (distance <= this.config.goodWindow && distance < bestDistance) {
        best = tile;
        bestDistance = distance;
      }
    }

    if (!best) return { hit: false, judgement: null, tile: null, offset: null, missed };

    const offset = atTime - best.time;
    const judgement: Judgement = Math.abs(offset) <= this.config.perfectWindow ? "perfect" : "good";
    best.judgement = judgement;
    best.hitOffset = offset;
    this.score += this.config.scores[judgement];
    this.counts[judgement]++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.advanceCursor();
    return { hit: true, judgement, tile: best, offset, missed };
  }

  /** Mark everything still unjudged as missed (song ended). */
  finish(): GameTile[] {
    const missed: GameTile[] = [];
    for (const tile of this.tiles) {
      if (!tile.judgement) {
        this.registerMiss(tile);
        missed.push(tile);
      }
    }
    this.cursor = this.tiles.length;
    this.laneCursor.fill(0);
    return missed;
  }

  snapshot(): GameSnapshot {
    const judged = this.judged;
    const maxPoints = this.total * this.config.scores.perfect;
    const earnedPoints = Math.max(0, this.score);
    return {
      score: this.score,
      combo: this.combo,
      maxCombo: this.maxCombo,
      counts: { ...this.counts },
      accuracy: judged === 0 ? 1 : earnedPoints / (judged * this.config.scores.perfect),
      judged,
      total: this.total,
      earnedPoints,
      maxPoints,
    };
  }

  /** Tiles within the visible time window, in chart order. */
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

  private registerMiss(tile: GameTile): void {
    tile.judgement = "miss";
    tile.hitOffset = null;
    this.counts.miss++;
    this.score += this.config.scores.miss;
    this.combo = 0;
  }

  private advanceCursor(): void {
    while (this.cursor < this.tiles.length && this.tiles[this.cursor].judgement) {
      this.cursor++;
    }
  }
}

export function emptySnapshot(): GameSnapshot {
  return {
    score: 0,
    combo: 0,
    maxCombo: 0,
    counts: { perfect: 0, good: 0, miss: 0 },
    accuracy: 1,
    judged: 0,
    total: 0,
    earnedPoints: 0,
    maxPoints: 0,
  };
}
