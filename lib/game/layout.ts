import type { Lane } from "@/lib/chart/types";
import { GAMEPLAY_CONFIG, type GameplayConfig } from "./config";
import type { TileKind } from "./types";

/**
 * Board geometry shared by the canvas renderer and the hit tests.
 * All values are CSS pixels.
 *
 * A tile's *bottom edge* is its leading edge: it sits exactly on the hit line
 * at the tile's target timestamp. Long tiles therefore extend upwards from the
 * line, which is what gives the playfield its tall, readable feel.
 */
export interface BoardLayout {
  width: number;
  height: number;
  laneWidth: number;
  /** Normal tile length (the visual body of a hold is longer). */
  tileHeight: number;
  tileWidth: number;
  /** Distance from the top of the board down to the hit line. */
  hitLineY: number;
  /** Field height above the hit line; also the distance travelled per fall. */
  fieldHeight: number;
  /** Pixels travelled per second at the configured fall duration. */
  pxPerSecond: number;
  /** Kept for callers that reason about the old field name. */
  travel: number;
}

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
  /** y of the tile's leading (bottom) edge. */
  bottomY: number;
  centerY: number;
  /** 0 when the leading edge enters the top of the field, 1 on the hit line. */
  progress: number;
  visible: boolean;
}

export function computeLayout(
  width: number,
  height: number,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): BoardLayout {
  const safeWidth = Math.max(1, Math.min(config.dimensions.maxBoardWidth, width));
  const safeHeight = Math.max(1, height);
  const laneWidth = safeWidth / config.lanes.length;

  // Keep some room underneath the hit line for hit effects, and never let the
  // line fall below 52% of the board on very short viewports.
  const desired = safeHeight * config.dimensions.hitLineRatio;
  const hitLineY = Math.max(safeHeight * 0.52, Math.min(desired, safeHeight - 88));

  const tileHeight = Math.max(
    config.dimensions.minTileHeight,
    Math.min(config.dimensions.maxTileHeight, hitLineY * config.dimensions.normalTileRatio),
  );
  const tileWidth = Math.max(
    Math.min(config.dimensions.minTileWidth, laneWidth - 4),
    Math.min(laneWidth - 4, laneWidth * config.dimensions.tileWidthRatio),
  );

  return {
    width: safeWidth,
    height: safeHeight,
    laneWidth,
    tileHeight,
    tileWidth,
    hitLineY,
    fieldHeight: hitLineY,
    travel: hitLineY,
    pxPerSecond: hitLineY / Math.max(0.2, config.fallDuration),
  };
}

/** Visual length of a tile: normal tiles are fixed, holds scale with time. */
export function tileLength(
  kind: TileKind,
  holdDuration: number,
  layout: BoardLayout,
): number {
  if (kind !== "hold" || holdDuration <= 0) return layout.tileHeight;
  return Math.max(layout.tileHeight * 1.4, holdDuration * layout.pxPerSecond);
}

/**
 * Project a tile onto the board for a given song time.
 *
 * progress = 1 - (target - songTime) / fallDuration, so a tile's leading edge
 * is exactly on the hit line (bottomY === hitLineY) at its target timestamp and
 * independent of any frame timing.
 */
export function tileRect(
  targetTime: number,
  songTime: number,
  lane: Lane,
  fallDuration: number,
  layout: BoardLayout,
  length: number = layout.tileHeight,
): TileRect {
  const progress = 1 - (targetTime - songTime) / fallDuration;
  const bottomY = progress * layout.fieldHeight;
  const y = bottomY - length;
  return {
    x: lane * layout.laneWidth + (layout.laneWidth - layout.tileWidth) / 2,
    y,
    width: layout.tileWidth,
    height: length,
    bottomY,
    centerY: bottomY - length / 2,
    progress,
    visible: progress >= 0 && bottomY <= layout.height + 4 && y < layout.height,
  };
}

/**
 * Seconds after a tile's target timestamp at which its whole body has left the
 * playfield: the leading edge has travelled one board height *plus* the tile's
 * own length past the hit line. Past this point a tile is genuinely gone, not
 * merely late, which is what the miss rule and the late hit window use.
 */
export function tileExitSeconds(
  length: number,
  layout: BoardLayout,
  fallDuration: number,
): number {
  const exitProgress = (layout.height + length) / Math.max(1, layout.fieldHeight);
  return Math.max(0, (exitProgress - 1) * fallDuration);
}

/**
 * The longest time any tile can stay visible after its target on this board.
 * Used to bound the draw range and the hit-test lookup window.
 */
export function maxExitSeconds(
  layout: BoardLayout,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): number {
  const longestHold = config.hold.durations.length > 0 ? Math.max(...config.hold.durations) : 0;
  return Math.max(
    config.timing.late,
    tileExitSeconds(layout.tileHeight, layout, config.fallDuration),
    tileExitSeconds(
      tileLength("hold", longestHold, layout),
      layout,
      config.fallDuration,
    ),
  );
}

/**
 * y of the hold progress front inside a tile body. 0 → the leading edge, 1 →
 * the tail, so the front travels upward as the hold is completed and the
 * remaining (bright) part of the body drains away.
 */
export function holdProgressFrontY(
  rect: { y: number; height: number; bottomY: number },
  completion: number,
): number {
  const share = Math.min(1, Math.max(0, completion));
  return rect.bottomY - rect.height * share;
}

export function isTileVisible(
  targetTime: number,
  songTime: number,
  fallDuration: number,
): boolean {
  const progress = 1 - (targetTime - songTime) / fallDuration;
  return progress >= 0 && progress <= 1.25;
}
