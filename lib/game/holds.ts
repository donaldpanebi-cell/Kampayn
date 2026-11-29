/**
 * Deterministic hold-note generation.
 *
 * The Phase 1 analysis detects onsets, not instrument sustain, so hold tiles
 * are a deliberate chart transformation: a small, seeded share of suitable
 * chord-free events is extended into a hold. The underlying event timestamp is
 * never changed — the hold simply asks the player to keep contact until
 * `time + duration`.
 *
 * The same chart always produces the same hold plan.
 */
import type { Chart, ChartEvent } from "@/lib/chart/types";
import { GAMEPLAY_CONFIG, type GameplayConfig } from "./config";

export interface HoldPlan {
  /** Chart event id → hold length in seconds. */
  byId: Map<string, number>;
  count: number;
  /** Events that were musically suitable for a hold. */
  eligible: number;
}

export function emptyHoldPlan(): HoldPlan {
  return { byId: new Map(), count: 0, eligible: 0 };
}

/**
 * An event may become a hold when it sits on the tracked pulse and carries
 * enough measured strength to feel like a sustained musical moment.
 */
export function isHoldEligible(event: ChartEvent): boolean {
  if (event.manual) return false;
  if (!event.onBeat) return false;
  return event.strength >= 0.5 || event.accentScore >= 0.5;
}

export function buildHoldPlan(
  chart: Chart,
  config: GameplayConfig = GAMEPLAY_CONFIG,
): HoldPlan {
  const plan: HoldPlan = { byId: new Map(), count: 0, eligible: 0 };
  if (!config.hold.enabled || chart.events.length === 0) return plan;

  const events = chart.events;
  const random = mulberry32(hashString(`${chart.id}|${chart.settings.seed}|holds`));

  const suitable = events
    .map((event, index) => ({ event, index }))
    .filter((entry) => isHoldEligible(entry.event));

  plan.eligible = suitable.length;
  if (suitable.length === 0) return plan;

  // Aim for `frequency` of the suitable events, never fewer than one on a
  // chart with enough material — a whole song with no holds would silently
  // drop the mechanic.
  const target =
    suitable.length >= 6 ? Math.max(1, Math.round(suitable.length * config.hold.frequency)) : 0;
  if (target === 0) return plan;

  // Holds go on the strongest suitable moments; the seeded jitter only breaks
  // ties, so the same chart always picks the same events.
  const ranked = suitable
    .map((entry) => ({
      ...entry,
      key: entry.event.strength + entry.event.accentScore + random() * 0.05,
    }))
    .sort((a, b) => b.key - a.key);

  const chosenTimes: number[] = [];
  for (const entry of ranked) {
    if (plan.count >= target) break;
    if (entry.event.time <= 0.4) continue;
    if (chosenTimes.some((time) => Math.abs(time - entry.event.time) < config.hold.minGap)) {
      continue;
    }
    // Keep the hold length varied but always musical and playable.
    const duration = pickDuration(random, config);
    if (laneBlocked(events, entry.index, duration, config.hold.laneClearance)) continue;
    plan.byId.set(entry.event.id, duration);
    chosenTimes.push(entry.event.time);
    plan.count += 1;
  }

  return plan;
}

/** Common length most of the time, with shorter and longer accents. */
function pickDuration(random: () => number, config: GameplayConfig): number {
  const { durations, commonDuration } = config.hold;
  const others = durations.filter((duration) => duration !== commonDuration);
  const weightCommon = others.length > 0 ? 0.62 : 1;
  let roll = random();
  if (roll < weightCommon) return commonDuration;
  roll = (roll - weightCommon) / Math.max(1e-6, 1 - weightCommon);
  return others[Math.min(others.length - 1, Math.floor(roll * others.length))] ?? commonDuration;
}

/**
 * A hold must not collide with another required tile in the same lane while it
 * is being held, so the player can never be asked for two inputs at once there.
 */
function laneBlocked(
  events: ChartEvent[],
  index: number,
  duration: number,
  clearance: number,
): boolean {
  const lane = events[index].lane;
  const start = events[index].time;
  const end = start + duration + clearance;
  for (let next = index + 1; next < events.length; next++) {
    const candidate = events[next];
    if (candidate.time > end) break;
    if (candidate.lane === lane) return true;
  }
  return false;
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
