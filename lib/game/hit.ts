/**
 * Direct tile hit testing.
 *
 * The playfield is tapped rather than a lane pad, so a press must land inside
 * the drawn body of a specific tile. Hit testing uses the exact same geometry
 * as the renderer and the exact same timing windows as the engine, which keeps
 * what the player sees and what is judged in sync.
 */
import { classifyOffset, GAMEPLAY_CONFIG, type GameplayConfig } from "./config";
import type { GameEngine } from "./engine";
import { tileLength, tileRect, type BoardLayout } from "./layout";
import type { GameTile } from "./types";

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
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(songTime)) return null;
  if (x < 0 || x > layout.width || y < 0 || y > layout.height) return null;

  const tiles = engine.tilesBetween(
    songTime - config.timing.early - 0.06,
    songTime + config.timing.late + 0.06,
  );

  let best: GameTile | null = null;
  let bestDistance = Infinity;

  for (const tile of tiles) {
    if (tile.judgement || tile.holdActive) continue;
    const offset = songTime - tile.time;
    if (classifyOffset(offset, config.timing) === null) continue;
    const rect = tileRect(
      tile.time,
      songTime,
      tile.lane,
      config.fallDuration,
      layout,
      tileLength(tile.kind, tile.holdDuration, layout),
    );
    if (x < rect.x || x > rect.x + rect.width) continue;
    if (y < rect.y || y > rect.bottomY) continue;
    const distance = Math.abs(offset);
    if (distance < bestDistance) {
      best = tile;
      bestDistance = distance;
    }
  }

  return best;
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
  const found: Array<{ tile: GameTile; distance: number }> = [];
  for (const tile of engine.tilesBetween(
    songTime - config.timing.early - 0.06,
    songTime + config.timing.late + 0.06,
  )) {
    if (tile.judgement || tile.holdActive) continue;
    const offset = songTime - tile.time;
    if (classifyOffset(offset, config.timing) === null) continue;
    const rect = tileRect(
      tile.time,
      songTime,
      tile.lane,
      config.fallDuration,
      layout,
      tileLength(tile.kind, tile.holdDuration, layout),
    );
    if (x < rect.x || x > rect.x + rect.width) continue;
    if (y < rect.y || y > rect.bottomY) continue;
    found.push({ tile, distance: Math.abs(offset) });
  }
  return found.sort((a, b) => a.distance - b.distance).map((entry) => entry.tile);
}
