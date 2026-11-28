/**
 * Chart statistics — every number is derived from the actual event list.
 */
import type { Chart, ChartStats, Lane } from "./types";

export function computeChartStats(chart: Chart): ChartStats {
  const events = chart.events;
  const total = events.length;
  const duration = Math.max(0.001, chart.song.duration);
  const laneCounts: [number, number, number, number] = [0, 0, 0, 0];

  for (const event of events) {
    if (event.lane >= 0 && event.lane <= 3) laneCounts[event.lane as Lane] += 1;
  }

  let onBeatEvents = 0;
  let accentEvents = 0;
  let manualEvents = 0;
  let minGap: number | null = null;
  let maxGap: number | null = null;

  for (let i = 0; i < events.length; i++) {
    const event = events[i];
    if (event.onBeat) onBeatEvents += 1;
    if (event.source !== "beat" && !event.manual) accentEvents += 1;
    if (event.manual) manualEvents += 1;
    if (i > 0) {
      const gap = Number((event.time - events[i - 1].time).toFixed(3));
      if (minGap === null || gap < minGap) minGap = gap;
      if (maxGap === null || gap > maxGap) maxGap = gap;
    }
  }

  const averageGap =
    total > 1 ? Number(((events[total - 1].time - events[0].time) / (total - 1)).toFixed(3)) : 0;

  return {
    difficulty: chart.difficulty,
    totalEvents: total,
    tilesPerMinute: Number(((total / duration) * 60).toFixed(1)),
    averageGap,
    minGap,
    maxGap,
    densityPerSecond: Number((total / duration).toFixed(3)),
    duration: Number(duration.toFixed(3)),
    laneCounts,
    laneShare: [
      share(laneCounts[0], total),
      share(laneCounts[1], total),
      share(laneCounts[2], total),
      share(laneCounts[3], total),
    ],
    onBeatEvents,
    offBeatEvents: total - onBeatEvents,
    accentEvents,
    manualEvents,
    beatAlignedShare: share(onBeatEvents, total),
    longestLaneRun: longestRun(events.map((event) => event.lane)),
  };
}

function share(count: number, total: number): number {
  if (total <= 0) return 0;
  return Number((count / total).toFixed(3));
}

function longestRun(lanes: Lane[]): number {
  let longest = 0;
  let current = 0;
  let previous: Lane | null = null;
  for (const lane of lanes) {
    if (lane === previous) current += 1;
    else current = 1;
    previous = lane;
    if (current > longest) longest = current;
  }
  return longest;
}

/** Events per second histogram for the compact density visual. */
export function densityBuckets(chart: Chart, bucketCount = 96): number[] {
  const buckets = new Array(Math.max(1, Math.min(bucketCount, 240))).fill(0);
  const duration = Math.max(0.001, chart.song.duration);
  for (const event of chart.events) {
    const index = Math.min(
      buckets.length - 1,
      Math.max(0, Math.floor((event.time / duration) * buckets.length)),
    );
    buckets[index] += 1;
  }
  return buckets;
}
