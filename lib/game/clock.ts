/**
 * Countdown / completion timing helpers.
 *
 * The countdown is driven by the high-resolution clock only until the audio
 * starts; from the first playing frame onwards the song clock is the audio
 * element's `currentTime`, which is the single source of truth for gameplay.
 */

export function countdownRemaining(elapsedMs: number, countdownSeconds: number): number {
  const elapsed = Math.max(0, elapsedMs) / 1000;
  return Math.max(0, countdownSeconds - elapsed);
}

/** Whole seconds still on the countdown: 3, 2, 1. */
export function countdownNumber(elapsedMs: number, countdownSeconds: number): number {
  const remaining = countdownSeconds - Math.max(0, elapsedMs) / 1000;
  return Math.max(1, Math.ceil(remaining));
}

export function countdownFinished(elapsedMs: number, countdownSeconds: number): boolean {
  return Math.max(0, elapsedMs) >= countdownSeconds * 1000;
}

/**
 * Visual song time during the countdown. Negative values mean "before the
 * song", so pre-roll tiles descend into view before the first hit.
 */
export function preRollSongTime(elapsedMs: number, countdownSeconds: number): number {
  return -countdownRemaining(elapsedMs, countdownSeconds);
}

/** True once the song clock has reached the end (with a short tail). */
export function songCompleted(songTime: number, duration: number, tail = 0.15): boolean {
  return duration > 0 && songTime >= duration - tail;
}
