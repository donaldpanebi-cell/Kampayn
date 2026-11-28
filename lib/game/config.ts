/**
 * Central gameplay configuration for the Chart Lab falling-tile preview.
 *
 * Timing windows, scoring, fall speed, countdown, controls and board dimensions
 * all live here so they can be tuned in one place. The engine and the renderer
 * read this object instead of hard-coding numbers.
 */

export interface LaneBinding {
  /** KeyboardEvent.code values that trigger this lane. */
  codes: string[];
  /** Short label shown on the touch pad and in the legend. */
  label: string;
}

export interface GameplayConfig {
  /** Seconds a tile takes to travel from the top of the field to the hit line. */
  fallDuration: number;
  /** Absolute timing windows in seconds. */
  perfectWindow: number;
  goodWindow: number;
  /** Points awarded per judgement. */
  scores: {
    perfect: number;
    good: number;
    miss: number;
  };
  /** Countdown length in seconds before the audio and gameplay clock start. */
  countdown: number;
  /** Seconds of song after the last allowed event before completion is forced. */
  completionTail: number;
  lanes: LaneBinding[];
  effects: {
    /** How long a hit judgement flash stays visible, in ms. */
    judgementMs: number;
    /** How long a lane press glow stays visible, in ms. */
    laneFlashMs: number;
    /** How long a miss flash stays visible, in ms. */
    missMs: number;
  };
  dimensions: {
    /** Distance from the bottom of the board to the hit line, in px. */
    hitLineInset: number;
    tileHeightRatio: number;
    minTileHeight: number;
    maxTileHeight: number;
    laneGapRatio: number;
    maxLaneGap: number;
  };
}

export const GAMEPLAY_CONFIG: GameplayConfig = {
  fallDuration: 1.85,
  perfectWindow: 0.05,
  goodWindow: 0.1,
  scores: { perfect: 100, good: 60, miss: 0 },
  countdown: 3,
  completionTail: 0,
  lanes: [
    { codes: ["KeyD", "ArrowLeft"], label: "D" },
    { codes: ["KeyF", "ArrowDown"], label: "F" },
    { codes: ["KeyJ", "ArrowUp"], label: "J" },
    { codes: ["KeyK", "ArrowRight"], label: "K" },
  ],
  effects: { judgementMs: 620, laneFlashMs: 190, missMs: 520 },
  dimensions: {
    hitLineInset: 84,
    tileHeightRatio: 0.17,
    minTileHeight: 12,
    maxTileHeight: 26,
    laneGapRatio: 0.12,
    maxLaneGap: 14,
  },
};

/** Lane index for a KeyboardEvent.code, or null when the key is not a lane. */
export function laneForCode(code: string, config: GameplayConfig = GAMEPLAY_CONFIG): number | null {
  for (let lane = 0; lane < config.lanes.length; lane++) {
    if (config.lanes[lane].codes.includes(code)) return lane;
  }
  return null;
}
