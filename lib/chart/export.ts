/**
 * Chart export serialization (JSON + CSV). The audio itself is never included.
 */
import { computeChartStats } from "./stats";
import {
  CHART_FORMAT,
  CHART_FORMAT_VERSION,
  GENERATOR_NAME,
  GENERATOR_VERSION,
  LANE_COUNT,
  type Chart,
  type ChartExportDocument,
} from "./types";

export function buildChartExport(
  chart: Chart,
  exportedAt: string = new Date().toISOString(),
): ChartExportDocument {
  const stats = computeChartStats(chart);
  return {
    format: CHART_FORMAT,
    formatVersion: CHART_FORMAT_VERSION,
    generator: { name: GENERATOR_NAME, version: GENERATOR_VERSION },
    exportedAt,
    chartId: chart.id,
    song: { name: chart.song.name, duration: chart.song.duration },
    analysis: {
      ...chart.analysis,
      duration: chart.song.duration,
    },
    difficulty: chart.difficulty,
    laneCount: LANE_COUNT,
    settings: chart.settings,
    stats,
    events: chart.events.map((event) => ({
      id: event.id,
      time: event.time,
      timeMs: Math.round(event.time * 1000),
      lane: event.lane,
      source: event.source,
      strength: event.strength,
      onBeat: event.onBeat,
      beatIndex: event.beatIndex,
      accentScore: event.accentScore,
      band: event.band,
      manual: Boolean(event.manual),
    })),
  };
}

export function chartToJson(chart: Chart, exportedAt?: string): string {
  return `${JSON.stringify(buildChartExport(chart, exportedAt), null, 2)}\n`;
}

export const CSV_HEADER =
  "#,time_seconds,time_ms,lane,source,strength,on_beat,accent_score";

export function chartToCsv(chart: Chart): string {
  const rows = chart.events.map((event, index) => {
    const cells = [
      String(index + 1),
      event.time.toFixed(3),
      String(Math.round(event.time * 1000)),
      String(event.lane),
      event.source,
      event.strength.toFixed(3),
      event.onBeat ? "true" : "false",
      event.accentScore.toFixed(3),
    ];
    return cells.join(",");
  });
  return `${[CSV_HEADER, ...rows].join("\n")}\n`;
}

export function chartFileName(chart: Chart, extension: "json" | "csv"): string {
  const base = chart.song.name
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-z0-9-_]+/gi, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase() || "chart";
  return `${base}-${chart.difficulty}-${chart.settings.seed}.${extension}`;
}
