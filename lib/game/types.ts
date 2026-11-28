import type { Chart, Lane } from "@/lib/chart/types";

export type Judgement = "perfect" | "good" | "miss";

/**
 * A playable copy of one chart event. The engine never mutates the chart
 * itself, so restarting restores the original timestamps and lanes.
 */
export interface GameTile {
  /** Position in the engine's time-sorted tile list. */
  index: number;
  /** Chart event id. */
  id: string;
  /** Target hit time in seconds (unchanged from the chart). */
  time: number;
  lane: Lane;
  judgement: Judgement | null;
  /** Signed input offset in seconds for successful hits. */
  hitOffset: number | null;
}

export interface GameCounts {
  perfect: number;
  good: number;
  miss: number;
}

export interface GameSnapshot {
  score: number;
  combo: number;
  maxCombo: number;
  counts: GameCounts;
  /** 0..1, weighted by the configured score values. */
  accuracy: number;
  judged: number;
  total: number;
  earnedPoints: number;
  maxPoints: number;
}

export interface PressResult {
  hit: boolean;
  judgement: Judgement | null;
  tile: GameTile | null;
  offset: number | null;
  /** Tiles that expired while handling this press and became misses. */
  missed: GameTile[];
}

/** Visual feedback note consumed by the canvas renderer. */
export interface GameEffect {
  id: number;
  lane: Lane;
  /** null = plain lane press; otherwise the judgement to flash. */
  judgement: Judgement | null;
  /** performance.now() timestamp. */
  at: number;
}

export interface GameSessionSummary {
  chartId: string;
  difficulty: Chart["difficulty"];
  songName: string;
  duration: number;
  totalTiles: number;
  snapshot: GameSnapshot;
}
