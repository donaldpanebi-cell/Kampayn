/**
 * Lightweight chart editing. Every function is pure: it returns a new chart and
 * leaves the input untouched, so the hook can keep snapshots for undo and the
 * UI can never mutate a generated chart in place.
 */
import type { Chart, ChartEvent, Lane } from "./types";

export interface ChartEditResult {
  chart: Chart;
  /** id of the touched/created event, when there is one */
  eventId?: string;
  /** human-readable reason when the edit was refused */
  error?: string;
}

const MIN_EDIT_GAP = 0.04;

export function deleteEvent(chart: Chart, eventId: string): ChartEditResult {
  const exists = chart.events.some((event) => event.id === eventId);
  if (!exists) return { chart, error: "That tile is no longer in the chart." };
  return {
    chart: {
      ...chart,
      events: chart.events.filter((event) => event.id !== eventId),
    },
  };
}

export function addEvent(
  chart: Chart,
  time: number,
  lane?: Lane,
): ChartEditResult {
  const duration = Math.max(0, chart.song.duration - 0.02);
  const at = Number(Math.min(duration, Math.max(0, time)).toFixed(3));
  const conflict = chart.events.find(
    (event) => Math.abs(event.time - at) < MIN_EDIT_GAP,
  );
  if (conflict) {
    return {
      chart,
      error: `A tile already exists ${Math.round(
        Math.abs(conflict.time - at) * 1000,
      )} ms away. Move the playhead first.`,
    };
  }

  const id = nextUserId(chart.events);
  const event: ChartEvent = {
    id,
    time: at,
    lane: lane ?? suggestLane(chart.events, at),
    source: "manual",
    strength: 0.5,
    onBeat: false,
    beatIndex: null,
    accentScore: 0,
    band: null,
    manual: true,
  };

  return {
    chart: { ...chart, events: sortEvents([...chart.events, event]) },
    eventId: id,
  };
}

export function setEventLane(
  chart: Chart,
  eventId: string,
  lane: Lane,
): ChartEditResult {
  const index = chart.events.findIndex((event) => event.id === eventId);
  if (index < 0) return { chart, error: "That tile is no longer in the chart." };
  if (lane < 0 || lane > 3) return { chart, error: "Lanes are numbered 0–3." };

  const events = [...chart.events];
  events[index] = { ...events[index], lane: Math.round(lane) as Lane };
  return { chart: { ...chart, events: sortEvents(events) }, eventId };
}

export function nudgeEvent(
  chart: Chart,
  eventId: string,
  deltaSeconds: number,
): ChartEditResult {
  const index = chart.events.findIndex((event) => event.id === eventId);
  if (index < 0) return { chart, error: "That tile is no longer in the chart." };

  const event = chart.events[index];
  const limit = Math.max(0, chart.song.duration - 0.02);
  const next = Number(Math.min(limit, Math.max(0, event.time + deltaSeconds)).toFixed(3));
  if (next === event.time) {
    return { chart, error: "That tile is already at the edge of the song." };
  }

  const conflict = chart.events.find(
    (other) => other.id !== eventId && Math.abs(other.time - next) < MIN_EDIT_GAP,
  );
  if (conflict) {
    return {
      chart,
      error: "Another tile is that close. Delete it first or nudge the other way.",
    };
  }

  const events = [...chart.events];
  events[index] = { ...event, time: next };
  return { chart: { ...chart, events: sortEvents(events) }, eventId };
}

function suggestLane(events: ChartEvent[], time: number): Lane {
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  let nearestBefore: ChartEvent | null = null;
  for (const event of events) {
    counts[event.lane] += 1;
    if (event.time <= time && (!nearestBefore || event.time > nearestBefore.time)) {
      nearestBefore = event;
    }
  }
  const max = Math.max(...counts);
  const candidates: Lane[] = [];
  for (let lane = 0; lane < 4; lane++) {
    if (counts[lane] === max) continue;
    if (nearestBefore && nearestBefore.lane === lane) continue;
    candidates.push(lane as Lane);
  }
  if (candidates.length > 0) return candidates[0];
  return nearestBefore ? (((nearestBefore.lane + 1) % 4) as Lane) : 0;
}

function nextUserId(events: ChartEvent[]): string {
  let highest = 0;
  for (const event of events) {
    const match = /^user-(\d+)$/.exec(event.id);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return `user-${String(highest + 1).padStart(4, "0")}`;
}

export function sortEvents(events: ChartEvent[]): ChartEvent[] {
  return [...events].sort((a, b) => a.time - b.time || a.lane - b.lane);
}
