import type { ChartDifficulty, ChartSettings } from "./types";

/**
 * Defaults are tuned per difficulty, so switching Easy → Hard changes the
 * selection rules and lane behaviour, not just a label.
 */
const PRESETS: Record<ChartDifficulty, Omit<ChartSettings, "difficulty" | "seed">> = {
  easy: {
    density: 0.52,
    minSpacing: 0.22,
    accentSensitivity: 0.66,
    offbeatInclusion: 0.3,
    variation: 0.5,
    beatPriority: 0.72,
  },
  hard: {
    density: 0.72,
    minSpacing: 0.12,
    accentSensitivity: 0.68,
    offbeatInclusion: 0.8,
    variation: 0.8,
    beatPriority: 0.3,
  },
};

export const DEFAULT_SEED = 7;

export function settingsForDifficulty(
  difficulty: ChartDifficulty,
  seed = DEFAULT_SEED,
): ChartSettings {
  return { difficulty, ...PRESETS[difficulty], seed };
}

export const DEFAULT_SETTINGS: ChartSettings = settingsForDifficulty("easy");
