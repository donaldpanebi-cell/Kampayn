/**
 * Per-pointer press tracking for the playfield.
 *
 * Pointer Events give every finger its own `pointerId`, and the game must treat
 * them independently: two or three fingers can press different tiles in the
 * same frame. This registry records which pointer already resolved a tile and
 * whether it owns a hold, which makes the input path idempotent:
 *
 * - a duplicate `pointerdown` for a pointer that is already pressing can never
 *   consume a second tile;
 * - a `pointerup` / `pointercancel` / `lostpointercapture` for a pointer that
 *   already released cannot resolve a hold twice;
 * - and any pointer that is still down when the session ends can be swept up
 *   so no hold is left stranded.
 *
 * It is framework-free so it can be unit tested outside React.
 */
import type { GameTile } from "./types";

export type PointerMode = "tap" | "hold";

export interface PointerPress {
  pointerId: number;
  mode: PointerMode;
  /** Tile this press resolved (tap) or is holding. */
  tile: GameTile;
  /** Song time of the press, in seconds. */
  at: number;
}

export class PointerRegistry {
  private readonly presses = new Map<number, PointerPress>();

  get size(): number {
    return this.presses.size;
  }

  has(pointerId: number): boolean {
    return this.presses.has(pointerId);
  }

  get(pointerId: number): PointerPress | null {
    return this.presses.get(pointerId) ?? null;
  }

  ids(): number[] {
    return [...this.presses.keys()];
  }

  holds(): PointerPress[] {
    return [...this.presses.values()].filter((press) => press.mode === "hold");
  }

  /**
   * Register a new press. Returns null when the pointer is already pressing,
   * which is how a repeated `pointerdown` for one finger is ignored.
   */
  begin(pointerId: number, mode: PointerMode, tile: GameTile, at: number): PointerPress | null {
    if (this.presses.has(pointerId)) return null;
    const press: PointerPress = { pointerId, mode, tile, at };
    this.presses.set(pointerId, press);
    return press;
  }

  /** Remove and return a press; null when the pointer was not pressing. */
  end(pointerId: number): PointerPress | null {
    const press = this.presses.get(pointerId) ?? null;
    if (press) this.presses.delete(pointerId);
    return press;
  }

  clear(): void {
    this.presses.clear();
  }
}
