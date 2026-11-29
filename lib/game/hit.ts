/**
 * Direct tile hit testing.
 *
 * The playfield is tapped rather than a lane pad, so a press must land inside
 * the drawn body of a specific tile. Hit testing uses the exact same geometry
 * as the renderer, the exact same timing rules as the engine, and a small
 * configurable tolerance, which keeps what the player sees and what is judged
 * in sync — including for tiles that have already crossed the hit line but are
 * still on screen.
 */
import { GAMEPLAY_CONFIG, type GameplayConfig } from "./config";
import type { GameEngine } from "./engine";
import {
  maxExitSeconds,
  tileLength,
  tileRect,
  type BoardLayout,
  type TileRect,
} from "./layout";
import type { GameTile } from "./types";

interface Candidate {
  tile: GameTile;
  rect: TileRect;
  distance: number;
}

/**
 * Every tile whose visible body is under the point, nearest to its target time
 * first. The lookup window covers the whole late range (a tile can stay on
 * screen for over a second past the line), so late taps resolve to the tile
 * the player is actually touching.
 */
function candidates(
  engine: GameEngine,
  layout: BoardLayout,
  x: number,
  y: number,
  songTime: number,
  config: GameplayConfig,
): Candidate[] {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(songTime)) return [];
  if (x < 0 || x > layout.width || y < 0 || y > layout.height) return [];

  const back = maxExitSeconds(layout, config) + 0.08;
  const forward = config.fallDuration + 0.12;
  const horizontal = config.input.horizontalTolerance;
  const vertical = config.input.verticalTolerance;

  const found: Candidate[] = [];
  for (const tile of engine.tilesBetween(songTime - back, songTime + forward)) {
    if (tile.judgement || tile.holdActive) continue;
    if (engine.gradeFor(tile, songTime) === null) continue;

    const rect = tileRect(
      tile.time,
      songTime,
      tile.lane,
      config.fallDuration,
      layout,
      tileLength(tile.kind, tile.holdDuration, layout),
    );
    // A tile whose whole body has left the bottom of the field is gone.
    if (rect.bottomY - rect.height >= layout.height) continue;

    const top = rect.y - vertical;
    const bottom = Math.min(rect.bottomY + vertical, layout.height);
    if (y < top || y > bottom) continue;
    if (x < rect.x - horizontal || x > rect.x + rect.width + horizontal) continue;

    // Nearest to its target time wins; the body offset only breaks ties.
    const dx =
      x < rect.x ? rect.x - x : x > rect.x + rect.width ? x - (rect.x + rect.width) : 0;
    const dy =
      y < rect.y ? rect.y - y : y > rect.bottomY ? y - rect.bottomY : 0;
    found.push({
      tile,
      rect,
      distance: Math.abs(tile.time - songTime) * 1000 + Math.hypot(dx, dy),
    });
  }

  return found.sort((a, b) => a.distance - b.distance);
}

/**
 * The tile under a board-space point at a song time, or null.
 * When tiles overlap, the one closest to its target time wins — the player is
 * always judged against the tile they are most likely aiming at.
 */
export function findTileAt(
  engine: GameEngine,
  layout: BoardLayout,
  x: number,
  y: number,
  songTime: number,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): GameTile | null {
  return candidates(engine, layout, x, y, songTime, config)[0]?.tile ?? null;
}

/** Every hittable tile under a point, ordered by timing distance. */
export function tilesAt(
  engine: GameEngine,
  layout: BoardLayout,
  x: number,
  y: number,
  songTime: number,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): GameTile[] {
  return candidates(engine, layout, x, y, songTime, config).map((entry) => entry.tile);
}
