import type { Lane } from "@/lib/chart/types";
import { GAMEPLAY_CONFIG, type GameplayConfig } from "./config";

/**
 * Board geometry shared by the canvas renderer and the geometry tests.
 * All values are CSS pixels.
 */
export interface BoardLayout {
  width: number;
  height: number;
  laneWidth: number;
  tileHeight: number;
  tileGap: number;
  /** Distance from the top of the board to the hit line's y position. */
  hitLineY: number;
  /** Vertical distance a tile centre travels between spawn and the hit line. */
  travel: number;
}

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
  centerY: number;
  /** 0 at spawn, 1 exactly on the hit line. */
  progress: number;
  visible: boolean;
}

export function computeLayout(
  width: number,
  height: number,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): BoardLayout {
  const safeWidth = Math.max(1, width);
  const safeHeight = Math.max(1, height);
  const laneWidth = safeWidth / config.lanes.length;
  const tileHeight = Math.max(
    config.dimensions.minTileHeight,
    Math.min(config.dimensions.maxTileHeight, laneWidth * config.dimensions.tileHeightRatio),
  );
  const tileGap = Math.min(config.dimensions.maxLaneGap, laneWidth * config.dimensions.laneGapRatio);
  const inset = Math.min(
    config.dimensions.hitLineInset,
    Math.max(40, safeHeight * 0.3),
  );
  const hitLineY = safeHeight - inset;
  return {
    width: safeWidth,
    height: safeHeight,
    laneWidth,
    tileHeight,
    tileGap,
    hitLineY,
    travel: hitLineY + tileHeight / 2,
  };
}

/**
 * Project a tile onto the board for a given song time.
 *
 * progress = 1 - (target - songTime) / fallDuration, so a tile is exactly on
 * the hit line (centerY === hitLineY) at its target timestamp and independent
 * of any frame timing.
 */
export function tileRect(
  targetTime: number,
  songTime: number,
  lane: Lane,
  fallDuration: number,
  layout: BoardLayout,
): TileRect {
  const progress = 1 - (targetTime - songTime) / fallDuration;
  const centerY = layout.hitLineY - (1 - progress) * layout.travel;
  const width = Math.max(4, layout.laneWidth - layout.tileGap);
  return {
    x: lane * layout.laneWidth + layout.tileGap / 2,
    y: centerY - layout.tileHeight / 2,
    width,
    height: layout.tileHeight,
    centerY,
    progress,
    visible: progress >= 0 && progress <= 1.08,
  };
}

export function isTileVisible(
  targetTime: number,
  songTime: number,
  fallDuration: number,
): boolean {
  const progress = 1 - (targetTime - songTime) / fallDuration;
  return progress >= 0 && progress <= 1.08;
}
