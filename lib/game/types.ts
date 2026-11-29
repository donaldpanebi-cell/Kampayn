import type { Lane } from "@/lib/chart/types";

/** Timing grades a tile can receive from a press. */
export type HitJudgement = "perfect" | "good" | "early" | "late";
/** Everything a tile can end up as, including an expiry miss. */
export type Judgement = HitJudgement | "miss";

export type TileKind = "tap" | "hold";

/**
 * A playable copy of one chart event. The engine never mutates the chart
 * itself, so restarting restores the original timestamps and lanes.
 *
 * A tile's visual length (hold body) is presentation only: every tile is
 * judged from its target timestamp.
 */
export interface GameTile {
  /** Position in the engine's time-sorted tile list. */
  index: number;
  /** Chart event id. */
  id: string;
  /** Target hit time in seconds (unchanged from the chart). */
  time: number;
  lane: Lane;
  kind: TileKind;
  /** Hold length in seconds; 0 for normal tiles. */
  holdDuration: number;
  judgement: Judgement | null;
  /** Signed input offset in seconds for a successful press. */
  hitOffset: number | null;
  /** Points actually awarded (set once the tile is resolved). */
  points: number;
  /** Grade of the initial press (holds keep it until they resolve). */
  pressJudgement: HitJudgement | null;
  /** Song time at which the hold was pressed, if it was. */
  holdStart: number | null;
  /** 0..1 share of the hold completed so far. */
  holdCompletion: number;
  /** True while the player is holding. */
  holdActive: boolean;
}

export interface GameCounts {
  perfect: number;
  good: number;
  early: number;
  late: number;
  miss: number;
}

export interface GameSnapshot {
  score: number;
  combo: number;
  maxCombo: number;
  counts: GameCounts;
  /** 0..1, computed from points earned against points possible for judged tiles. */
  accuracy: number;
  judged: number;
  total: number;
  holds: number;
  holdsCompleted: number;
  earnedPoints: number;
  maxPoints: number;
}

export interface PressResult {
  hit: boolean;
  judgement: Judgement | null;
  tile: GameTile | null;
  offset: number | null;
  /** True when the press started a hold instead of scoring a tap. */
  holdStarted: boolean;
  /** Tiles that expired while handling this press and became misses. */
  missed: GameTile[];
  /** Holds that reached their end while handling this press. */
  completed: GameTile[];
}

/** Result of releasing a hold, early or at its end. */
export interface HoldOutcome {
  tile: GameTile;
  /** Share of the hold that was completed, 0..1. */
  completion: number;
  /** Points awarded for the hold (press grade + hold bonus). */
  points: number;
  completed: boolean;
  judgement: Judgement;
}

/** Visual feedback consumed by the canvas renderer. */
export interface GameEffect {
  id: number;
  lane: Lane;
  type: "hit" | "miss" | "hold" | "press" | "break";
  judgement: Judgement | null;
  /** performance.now() timestamp. */
  at: number;
}
