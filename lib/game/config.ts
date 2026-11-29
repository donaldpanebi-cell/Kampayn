/**
 * Central gameplay configuration for the Chart Lab falling-tile playfield.
 *
 * Timing windows, scoring, hold-note rules, fall speed, countdown, input
 * mapping and board proportions all live here so they can be tuned in one
 * place. The engine, hit testing and the renderer read this object instead of
 * hard-coding numbers.
 */

export interface LaneBinding {
  /** KeyboardEvent.code values for the optional desktop fallback. */
  codes: string[];
  /** Short internal label (never rendered as the primary control). */
  label: string;
}

/** Timing grades around a tile's target timestamp, in seconds. */
export interface TimingConfig {
  perfect: number;
  good: number;
  /** How far *before* the target a tile may still be hit. */
  early: number;
  /** How far *after* the target a tile may still be hit. */
  late: number;
}

export interface HoldConfig {
  enabled: boolean;
  /** Hold lengths in seconds, chosen deterministically per tile. */
  durations: number[];
  /** The most common hold length. */
  commonDuration: number;
  /** Share of eligible chart events turned into hold tiles. */
  frequency: number;
  /** Minimum seconds between the start of two hold tiles. */
  minGap: number;
  /** Clearance kept from any later tile in the same lane, in seconds. */
  laneClearance: number;
  /** Bonus points for a fully held note (on top of the press grade). */
  bonus: number;
  /** Below this completion share the hold fails outright. */
  minCompletion: number;
  /** Completion share from which the press grade is kept. */
  fullCompletion: number;
  /**
   * A late grab needs this share of the hold still ahead of it, otherwise the
   * press is refused (the tile stays playable, it is just too short to hold).
   */
  minGrabRemaining: number;
}

export interface GameplayConfig {
  /** Seconds a tile takes to travel from the top of the field to the hit line. */
  fallDuration: number;
  timing: TimingConfig;
  /** Points awarded per judgement. */
  scores: {
    perfect: number;
    good: number;
    early: number;
    late: number;
    miss: number;
  };
  hold: HoldConfig;
  /** Countdown length in seconds before the audio and gameplay clock start. */
  countdown: number;
  /** Seconds of song after the last allowed event before completion is forced. */
  completionTail: number;
  lanes: LaneBinding[];
  /** Extra slop around a tile's drawn body when hit testing, in CSS pixels. */
  input: {
    horizontalTolerance: number;
    verticalTolerance: number;
  };
  effects: {
    /** How long a judgement flash stays visible, in ms. */
    judgementMs: number;
    /** How long a hit burst stays visible, in ms. */
    hitMs: number;
    /** How long a lane press glow stays visible, in ms. */
    laneFlashMs: number;
    /** How long a miss flash stays visible, in ms. */
    missMs: number;
    /** How long a hold-completion flash stays visible, in ms. */
    holdMs: number;
  };
  dimensions: {
    /** The playfield never grows wider than this, even on a desktop. */
    maxBoardWidth: number;
    /** Hit line position as a share of the playfield height. */
    hitLineRatio: number;
    /** Normal tile length as a share of the distance to the hit line. */
    normalTileRatio: number;
    minTileHeight: number;
    maxTileHeight: number;
    /** Tile width as a share of the lane width. */
    tileWidthRatio: number;
    minTileWidth: number;
  };
}

export const GAMEPLAY_CONFIG: GameplayConfig = {
  fallDuration: 1.85,
  timing: { perfect: 0.05, good: 0.1, early: 0.26, late: 0.16 },
  scores: { perfect: 100, good: 60, early: 30, late: 22, miss: 0 },
  hold: {
    enabled: true,
    durations: [0.7, 1, 1.4],
    commonDuration: 1,
    frequency: 0.07,
    minGap: 2.4,
    laneClearance: 0.16,
    bonus: 100,
    minCompletion: 0.35,
    fullCompletion: 0.92,
    minGrabRemaining: 0.25,
  },
  countdown: 3,
  completionTail: 0,
  lanes: [
    { codes: ["KeyD", "ArrowLeft"], label: "L1" },
    { codes: ["KeyF", "ArrowDown"], label: "L2" },
    { codes: ["KeyJ", "ArrowUp"], label: "L3" },
    { codes: ["KeyK", "ArrowRight"], label: "L4" },
  ],
  input: { horizontalTolerance: 8, verticalTolerance: 10 },
  effects: { judgementMs: 560, hitMs: 380, laneFlashMs: 170, missMs: 460, holdMs: 620 },
  dimensions: {
    maxBoardWidth: 520,
    hitLineRatio: 0.66,
    normalTileRatio: 0.29,
    minTileHeight: 52,
    maxTileHeight: 250,
    tileWidthRatio: 0.84,
    minTileWidth: 32,
  },
};

/** Lane index for a KeyboardEvent.code, or null when the key is not a lane. */
export function laneForCode(code: string, config: GameplayConfig = GAMEPLAY_CONFIG): number | null {
  for (let lane = 0; lane < config.lanes.length; lane++) {
    if (config.lanes[lane].codes.includes(code)) return lane;
  }
  return null;
}

/**
 * Grade an input offset (input time − target time, in seconds).
 * Returns null when the offset is outside every playable window.
 */
export function classifyOffset(
  offset: number,
  timing: TimingConfig = GAMEPLAY_CONFIG.timing,
): "perfect" | "good" | "early" | "late" | null {
  if (!Number.isFinite(offset)) return null;
  const magnitude = Math.abs(offset);
  if (magnitude <= timing.perfect) return "perfect";
  if (magnitude <= timing.good) return "good";
  if (offset < 0 && -offset <= timing.early) return "early";
  if (offset > 0 && offset <= timing.late) return "late";
  return null;
}

/** True when a tile may be tapped at this offset (used by hit testing). */
export function isHittableOffset(
  offset: number,
  timing: TimingConfig = GAMEPLAY_CONFIG.timing,
): boolean {
  return classifyOffset(offset, timing) !== null;
}

/** Maximum points one tile can award, used for accuracy denominators. */
export function maxPointsFor(
  kind: "tap" | "hold",
  config: GameplayConfig = GAMEPLAY_CONFIG,
): number {
  return kind === "hold" ? config.scores.perfect + config.hold.bonus : config.scores.perfect;
}
