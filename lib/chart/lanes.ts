/**
 * Four-lane assignment.
 *
 * Lanes are chosen from musical evidence plus playability rules — never at
 * random. Low-band hits lean left, high-band hits lean right, the least-used
 * lane gets a fairness bonus, and consecutive/time-adjacent repeats are
 * penalised. A deterministic jitter (seeded) breaks ties without making the
 * result unpredictable.
 */
import type { ChartCandidate } from "./candidates";
import type { ChartBandMix, ChartSettings, Lane } from "./types";

/** Per-lane preference for low / mid / high band content. */
const LANE_PROFILES: ChartBandMix[] = [
  { low: 1, mid: 0.3, high: 0.12 },
  { low: 0.75, mid: 0.95, high: 0.32 },
  { low: 0.32, mid: 0.95, high: 0.78 },
  { low: 0.12, mid: 0.35, high: 1 },
];

export function assignLanes(
  candidates: ChartCandidate[],
  settings: ChartSettings,
): Lane[] {
  const lanes: Lane[] = [];
  const counts: [number, number, number, number] = [0, 0, 0, 0];
  const recent: Lane[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const candidate = candidates[i];
    const previous = lanes.length > 0 ? lanes[lanes.length - 1] : null;
    const previousTime = i > 0 ? candidates[i - 1].time : null;
    const gap = previousTime === null ? Infinity : candidate.time - previousTime;
    const total = Math.max(1, lanes.length);

    const weights: number[] = [0, 0, 0, 0];
    for (let laneIndex = 0; laneIndex < 4; laneIndex++) {
      const lane = laneIndex as Lane;
      let weight = 0;

      if (candidate.band) {
        const affinity = bandAffinity(candidate.band, lane);
        weight += 0.55 * (affinity - 0.4);
      }

      // Spread usage across all four lanes without forcing changes mid-phrase.
      const maxCount = Math.max(...counts);
      const spread = (maxCount - counts[lane]) / total;
      weight += 0.5 * spread * (0.65 + 0.5 * settings.variation);

      if (previous !== null && lane === previous) {
        weight -= 1.15;
        // Two in a row is already awkward; a third is a rule, not a preference.
        if (lanes.length >= 2 && lanes[lanes.length - 2] === lane) weight -= 1.9;
      }

      const recentIndex = recent.lastIndexOf(lane);
      if (recentIndex >= 0) {
        weight -= 0.12 * (recentIndex + 1);
      }

      // Fast sequences prefer neighbouring lanes; wide jumps are harder to read.
      if (previous !== null && gap < 0.3) {
        weight -= 0.14 * Math.max(0, Math.abs(lane - previous) - 1);
        if (gap < 0.16 && lane === previous) weight -= 0.55;
      }

      weight -= repetitionPenalty(recent, lane, settings.variation);
      weight += (jitter(settings.seed, i, lane) - 0.5) * 0.55 * settings.variation;

      weights[lane] = weight;
    }

    let lane = bestLane(weights);
    // Hard guarantee: never place three tiles on one lane back-to-back.
    if (
      lanes.length >= 2 &&
      lanes[lanes.length - 1] === lane &&
      lanes[lanes.length - 2] === lane
    ) {
      lane = bestLane(weights, lane);
    }

    lanes.push(lane);
    counts[lane] += 1;
    recent.push(lane);
    if (recent.length > 6) recent.shift();
  }

  return lanes;
}

function bandAffinity(band: ChartBandMix, lane: Lane): number {
  const profile = LANE_PROFILES[lane];
  const total = band.low + band.mid + band.high || 1;
  return (
    (band.low * profile.low + band.mid * profile.mid + band.high * profile.high) / total
  );
}

/**
 * Penalises a lane choice that would recreate a just-played cycle. Catches the
 * "0,1,0,1…" and "0,1,2,0,1,2…" patterns that read as mechanical.
 */
function repetitionPenalty(recent: Lane[], candidate: Lane, variation: number): number {
  if (variation <= 0 || recent.length < 4) return 0;
  let penalty = 0;
  for (const period of [2, 3, 4]) {
    if (recent.length < period * 2) continue;
    const last = recent.slice(recent.length - period);
    const before = recent.slice(recent.length - period * 2, recent.length - period);
    let identical = true;
    for (let i = 0; i < period; i++) {
      if (last[i] !== before[i]) {
        identical = false;
        break;
      }
    }
    if (identical && last[0] === candidate) penalty += 0.7 * variation;
  }
  return penalty;
}

function bestLane(weights: number[], exclude?: Lane): Lane {
  let best: Lane = 0;
  let bestWeight = -Infinity;
  for (let lane = 0; lane < 4; lane++) {
    if (exclude !== undefined && lane === exclude) continue;
    if (weights[lane] > bestWeight) {
      bestWeight = weights[lane];
      best = lane as Lane;
    }
  }
  return best;
}

/** Small deterministic integer hash → [0,1). */
function jitter(seed: number, index: number, lane: number): number {
  let x = (seed | 0) ^ Math.imul(index + 1, 374761393) ^ Math.imul(lane + 1, 668265263);
  x = Math.imul(x ^ (x >>> 13), 1274126177);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
