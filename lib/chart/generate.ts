/**
 * Chart generation orchestrator.
 *
 * Pure function: analysis + song metadata + settings in, a complete immutable
 * chart out. Deterministic for identical inputs, including the seed.
 */
import type { AnalysisResult } from "../analysis/types";
import { buildCandidates } from "./candidates";
import { assignLanes } from "./lanes";
import { selectChartCandidates } from "./select";
import {
  CHART_FORMAT_VERSION,
  GENERATOR_NAME,
  GENERATOR_VERSION,
  type Chart,
  type ChartEvent,
  type ChartSettings,
} from "./types";

export interface GenerateChartOptions {
  analysis: AnalysisResult;
  song: {
    name: string;
    duration: number;
  };
  settings: ChartSettings;
}

export function generateChart(options: GenerateChartOptions): Chart {
  const { analysis } = options;
  const settings = normaliseSettings(options.settings);
  const duration = Math.max(
    options.song.duration || 0,
    analysis.duration || 0,
    0.001,
  );

  const candidates = buildCandidates(analysis, settings);
  const { selected } = selectChartCandidates(
    candidates,
    settings,
    duration,
    analysis.beatPeriod,
  );
  const lanes = assignLanes(selected, settings);

  const events: ChartEvent[] = selected
    .map((candidate, index) => ({
      id: `evt-${String(index + 1).padStart(4, "0")}`,
      time: candidate.time,
      lane: lanes[index] ?? 0,
      source: candidate.source,
      strength: candidate.salience,
      onBeat: candidate.onBeat,
      beatIndex: candidate.beatIndex,
      accentScore: candidate.accentScore,
      band: candidate.band,
      manual: false,
    }))
    .sort((a, b) => a.time - b.time || a.lane - b.lane);

  return {
    formatVersion: CHART_FORMAT_VERSION,
    id: `chart-${settings.difficulty}-${settings.seed}-${Math.round(duration * 1000)}`,
    difficulty: settings.difficulty,
    settings,
    song: {
      name: options.song.name,
      duration: Number(duration.toFixed(3)),
    },
    analysis: {
      analyzerVersion: analysis.analyzerVersion,
      bpm: analysis.bpm,
      bpmConfidence: analysis.bpmConfidence,
      beatPeriod: analysis.beatPeriod,
      beatCount: analysis.beats.length,
      onsetCount: analysis.onsets.length,
      accentCount: analysis.accents.length,
      candidateCount: analysis.events.length,
      warnings: [...analysis.meta.warnings],
    },
    events,
  };
}

export { GENERATOR_NAME, GENERATOR_VERSION };

export function normaliseSettings(settings: ChartSettings): ChartSettings {
  const clamp01 = (value: number) =>
    Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
  return {
    difficulty: settings.difficulty === "hard" ? "hard" : "easy",
    density: clamp01(settings.density),
    minSpacing: Number(
      Math.min(1.5, Math.max(0.06, Number.isFinite(settings.minSpacing) ? settings.minSpacing : 0.24)).toFixed(3),
    ),
    accentSensitivity: clamp01(settings.accentSensitivity),
    offbeatInclusion: clamp01(settings.offbeatInclusion),
    variation: clamp01(settings.variation),
    beatPriority: clamp01(settings.beatPriority),
    seed: Number.isFinite(settings.seed) ? Math.max(0, Math.round(settings.seed)) : 1,
  };
}
