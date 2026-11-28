/**
 * Chart format types for Panugo Chart Lab.
 *
 * This module is deliberately free of React and browser APIs: the generator,
 * statistics, editor and exporters all operate on these plain objects so they
 * can be tested headlessly and reused by a future falling-tile game engine.
 */

export const CHART_FORMAT = "panugo-chart";
export const CHART_FORMAT_VERSION = 1;
export const GENERATOR_NAME = "PANUGO CHART LAB";
export const GENERATOR_VERSION = "0.2.0";
export const LANE_COUNT = 4;

export type ChartDifficulty = "easy" | "hard";
export type Lane = 0 | 1 | 2 | 3;
export const LANES: Lane[] = [0, 1, 2, 3];

/**
 * Where an event came from musically.
 * - `beat`     the tracked pulse itself (no accent onset was matched)
 * - `kick` / `snare` / `hat` / `tonal`  a detected accent of that character
 * - `accent`   a detected accent that did not match a specific band profile
 * - `manual`   placed by the editor
 */
export type ChartEventSource =
  | "beat"
  | "kick"
  | "snare"
  | "hat"
  | "tonal"
  | "accent"
  | "manual";

/** Low / mid / high share of the matched onset's energy, each 0..1. */
export interface ChartBandMix {
  low: number;
  mid: number;
  high: number;
}

export interface ChartEvent {
  /** Stable identifier within a chart (`evt-0001`, `user-0001`, …). */
  id: string;
  /** Target hit time in seconds from the start of the song. */
  time: number;
  /** 0 = left outer, 1 = left inner, 2 = right inner, 3 = right outer. */
  lane: Lane;
  source: ChartEventSource;
  /** 0..1 musical salience used for selection (not an invented accent). */
  strength: number;
  /** True when the event sits on the tracked pulse. */
  onBeat: boolean;
  /** Index into AnalysisResult.beats for pulse-pinned events. */
  beatIndex: number | null;
  /** 0..1 measured accent score; 0 for a bare tracked beat. */
  accentScore: number;
  band: ChartBandMix | null;
  /** True when the event was placed by the editor rather than the generator. */
  manual?: boolean;
}

/** User-facing generation settings — every field is part of chart provenance. */
export interface ChartSettings {
  difficulty: ChartDifficulty;
  /** 0..1 overall event budget. */
  density: number;
  /** Minimum gap between generated events, in seconds. */
  minSpacing: number;
  /** 0..1 — higher keeps more marginal accents. */
  accentSensitivity: number;
  /** 0..1 — how much off-pulse detail beyond the main beats is used. */
  offbeatInclusion: number;
  /** 0..1 — lane/pattern variety and metronome-breaking strength. */
  variation: number;
  /** 0..1 — 0 favours musical detail, 1 favours the main pulse. */
  beatPriority: number;
  /** Deterministic tiebreak seed; "Regenerate" advances it. */
  seed: number;
}

export interface ChartAnalysisMeta {
  analyzerVersion: string;
  bpm: number;
  bpmConfidence: number;
  beatPeriod: number;
  beatCount: number;
  onsetCount: number;
  accentCount: number;
  candidateCount: number;
  warnings: string[];
}

export interface Chart {
  formatVersion: number;
  /** Deterministic id for this generation (difficulty + seed + duration). */
  id: string;
  difficulty: ChartDifficulty;
  settings: ChartSettings;
  song: {
    name: string;
    duration: number;
  };
  analysis: ChartAnalysisMeta;
  /** Sorted by time, then lane. */
  events: ChartEvent[];
}

export interface ChartStats {
  difficulty: ChartDifficulty;
  totalEvents: number;
  tilesPerMinute: number;
  averageGap: number;
  minGap: number | null;
  maxGap: number | null;
  densityPerSecond: number;
  duration: number;
  /** Counts per lane, index 0..3. */
  laneCounts: [number, number, number, number];
  laneShare: [number, number, number, number];
  onBeatEvents: number;
  offBeatEvents: number;
  /** Events that came from a detected accent (includes off-beat detail). */
  accentEvents: number;
  manualEvents: number;
  beatAlignedShare: number;
  /** Highest number of back-to-back tiles on one lane. */
  longestLaneRun: number;
}

/** Serialized JSON document written by the exporter. */
export interface ChartExportDocument {
  format: typeof CHART_FORMAT;
  formatVersion: number;
  generator: {
    name: string;
    version: string;
  };
  exportedAt: string;
  chartId: string;
  song: Chart["song"];
  analysis: ChartAnalysisMeta & {
    duration: number;
  };
  difficulty: ChartDifficulty;
  laneCount: number;
  settings: ChartSettings;
  stats: ChartStats;
  events: Array<{
    id: string;
    time: number;
    timeMs: number;
    lane: Lane;
    source: ChartEventSource;
    strength: number;
    onBeat: boolean;
    beatIndex: number | null;
    accentScore: number;
    band: ChartBandMix | null;
    manual: boolean;
  }>;
}
