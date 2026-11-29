/**
 * Musical event selection.
 *
 * The goal is a playable rhythm, not a transcript: candidates are ranked by
 * measured salience (accent evidence × pulse strength × energy context) and
 * chosen under a spacing budget, then gap-filled so active passages never go
 * empty and thinned so the chart does not turn into a metronome.
 */
import type { ChartCandidate } from "./candidates";
import { isNearSilence, isQuietCandidate } from "./candidates";
import type { ChartSettings } from "./types";

export interface SelectionResult {
  selected: ChartCandidate[];
  /** number of candidates that passed the mood/energy gates */
  eligible: number;
  /** effective event budget for this duration/settings */
  budget: number;
}

export function selectChartCandidates(
  candidates: ChartCandidate[],
  settings: ChartSettings,
  duration: number,
  beatPeriod: number,
): SelectionResult {
  const easy = settings.difficulty === "easy";
  const period = beatPeriod > 0 ? beatPeriod : 0.5;
  const minSpacing = Math.max(0.06, settings.minSpacing);

  // Easy keeps a lower event rate than Hard, but not so low that the player
  // waits between tiles: roughly one tile per beat instead of one per two.
  const baseRate = easy ? 2 : 2.8;
  const budget = Math.max(
    2,
    Math.round(duration * baseRate * (0.45 + settings.density * 1.1)),
  );

  // Easier charts need stronger evidence before a tile is placed.
  const threshold = easy
    ? 0.44 + (1 - settings.accentSensitivity) * 0.26
    : 0.18 + (1 - settings.accentSensitivity) * 0.3;

  const gapLimit = Math.max(1.1, period * (easy ? 2.6 : 2.5));

  const eligible = candidates.filter((candidate) =>
    isEligible(candidate, settings, threshold),
  );

  // Rank by musical salience; time breaks ties so generation is deterministic.
  const ranked = [...eligible].sort(
    (a, b) => b.salience - a.salience || a.time - b.time,
  );

  const chosen: ChartCandidate[] = [];
  const occupied: number[] = [];

  for (const candidate of ranked) {
    if (chosen.length >= budget) break;
    // `isEligible` has already vetted every candidate. Easy additionally takes
    // clearly struck off-beat accents that rank below the on-pulse threshold,
    // which is what gives it movement without extra difficulty.
    if (!easy && candidate.salience < threshold) break;
    const spacing = spacingFor(candidate, minSpacing);
    if (hasConflict(occupied, candidate.time, spacing)) continue;
    chosen.push(candidate);
    insertSorted(occupied, candidate.time);
  }

  fillGaps(chosen, occupied, eligible, settings, duration, gapLimit, minSpacing);
  breakMetronome(chosen, occupied, settings, period, minSpacing);

  chosen.sort((a, b) => a.time - b.time || b.salience - a.salience);
  return { selected: chosen, eligible: eligible.length, budget };
}

function isEligible(
  candidate: ChartCandidate,
  settings: ChartSettings,
  threshold: number,
): boolean {
  if (candidate.time <= 0.02) return false;

  // A quiet or near-silent passage may keep one or two very clear hits, but it
  // must not be flooded with marginal detections.
  if (isNearSilence(candidate)) {
    return candidate.accentScore >= 0.82 && candidate.salience >= threshold * 0.9;
  }
  if (isQuietCandidate(candidate)) {
    if (candidate.accentScore < 0.62) return false;
    if (candidate.salience < threshold * 1.05) return false;
  }

  if (!candidate.onBeat) {
    // Off-pulse detail is opt-in. Easy only takes clearly struck off-beat
    // accents as a change of pace, because its job is to stay readable, not to
    // reproduce every syncopation.
    if (settings.offbeatInclusion < 0.18) return false;
    if (candidate.accentScore < 0.35) return false;
    if (settings.difficulty === "easy") {
      return candidate.accentScore >= 0.62 && candidate.salience >= 0.3;
    }
    const boost = 0.75 + 0.35 * settings.offbeatInclusion;
    return candidate.salience * boost >= threshold;
  }

  return candidate.salience >= threshold;
}

/**
 * Easy charts stay mostly on the pulse. A strong off-beat accent is allowed to
 * fill a long gap so the chart keeps moving without asking for fast lane
 * changes, which is what makes Easy feel slow rather than easy.
 */
function easyOffbeat(settings: ChartSettings, candidate: ChartCandidate): boolean {
  return (
    settings.difficulty === "easy" &&
    settings.offbeatInclusion >= 0.2 &&
    candidate.accentScore >= 0.62 &&
    candidate.salience >= 0.3
  );
}

function spacingFor(candidate: ChartCandidate, base: number): number {
  if (isQuietCandidate(candidate)) return base * 1.8;
  return base;
}

/**
 * Adds the strongest available on-beat event inside long empty stretches of
 * active music. Keeps the chart from dropping out in a busy section without
 * filling quiet music with filler tiles.
 */
function fillGaps(
  chosen: ChartCandidate[],
  occupied: number[],
  eligible: ChartCandidate[],
  settings: ChartSettings,
  duration: number,
  gapLimit: number,
  minSpacing: number,
) {
  if (chosen.length === 0) return;
  const sorted = [...chosen].sort((a, b) => a.time - b.time);
  const gaps: Array<[number, number]> = [];

  if (sorted[0].time > gapLimit) gaps.push([0, sorted[0].time]);
  for (let i = 1; i < sorted.length; i++) {
    const gap = sorted[i].time - sorted[i - 1].time;
    if (gap > gapLimit) gaps.push([sorted[i - 1].time, sorted[i].time]);
  }
  const last = sorted[sorted.length - 1].time;
  if (duration - last > gapLimit) gaps.push([last, duration]);

  const chosenTimes = new Set(sorted.map((candidate) => candidate.time));
  for (const [start, end] of gaps) {
    // Split a very long gap into playable chunks rather than one lonely tile.
    const pieces = Math.max(1, Math.round((end - start) / (gapLimit * 0.9)));
    for (let piece = 0; piece < pieces; piece++) {
      const low = start + ((end - start) * piece) / pieces;
      const high = start + ((end - start) * (piece + 1)) / pieces;
      const filler = eligible
        .filter(
          (candidate) =>
            candidate.time > low + minSpacing &&
            candidate.time < high - minSpacing * 0.25 &&
            (candidate.onBeat || easyOffbeat(settings, candidate)) &&
            !chosenTimes.has(candidate.time) &&
            candidate.salience >= 0.16 &&
            (!isQuietCandidate(candidate) || candidate.accentScore >= 0.7),
        )
        .sort((a, b) => b.salience - a.salience || a.time - b.time)[0];
      if (!filler) continue;
      if (hasConflict(occupied, filler.time, spacingFor(filler, minSpacing))) continue;
      chosen.push(filler);
      chosenTimes.add(filler.time);
      insertSorted(occupied, filler.time);
      if (settings.variation < 0.25) break;
    }
  }
}

/**
 * Detects stretches of evenly spaced on-beat tiles and thins them, so a loop
 * with a strong four-to-the-floor kick does not become a pure metronome. Strong
 * accented hits are never removed by this pass.
 */
function breakMetronome(
  chosen: ChartCandidate[],
  occupied: number[],
  settings: ChartSettings,
  beatPeriod: number,
  minSpacing: number,
) {
  if (settings.variation < 0.2 || chosen.length < 8) return;
  const sorted = [...chosen].sort((a, b) => a.time - b.time);
  const periodLow = beatPeriod * 0.86;
  const periodHigh = beatPeriod * 1.14;
  // Easy deliberately remains pulse-led: thinning its beat layer is exactly
  // what made the mode feel like a slow demonstration, and its lane patterns
  // already stop it from reading as a metronome.
  if (settings.difficulty === "easy") return;

  const removeEvery = settings.variation > 0.65 ? 2 : 3;
  const minRun = 6;
  const removals = new Set<ChartCandidate>();

  let runStart = 0;
  for (let i = 1; i <= sorted.length; i++) {
    const continues =
      i < sorted.length &&
      sorted[i].time - sorted[i - 1].time >= periodLow &&
      sorted[i].time - sorted[i - 1].time <= periodHigh;
    if (continues) continue;
    const runLength = i - runStart;
    if (runLength >= minRun) {
      for (let k = runStart + 2; k < i; k += removeEvery) {
        const candidate = sorted[k];
        if (!candidate.onBeat) continue;
        if (candidate.accentScore >= 0.85) continue;
        // Never thin a passage into a hole longer than the spacing budget allows.
        const previous = sorted[k - 1];
        const next = sorted[k + 1];
        if (next && next.time - previous.time > Math.max(beatPeriod * 3, minSpacing * 4)) {
          continue;
        }
        removals.add(candidate);
      }
    }
    runStart = i;
  }

  if (removals.size === 0) return;
  for (const candidate of removals) {
    const index = chosen.indexOf(candidate);
    if (index < 0) continue;
    chosen.splice(index, 1);
    removeSorted(occupied, candidate.time);
  }
}

function hasConflict(occupied: number[], time: number, spacing: number): boolean {
  let lo = 0;
  let hi = occupied.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (occupied[mid] < time) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && time - occupied[lo - 1] < spacing) return true;
  if (lo < occupied.length && occupied[lo] - time < spacing) return true;
  return false;
}

function insertSorted(values: number[], value: number) {
  let lo = 0;
  let hi = values.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] < value) lo = mid + 1;
    else hi = mid;
  }
  values.splice(lo, 0, value);
}

function removeSorted(values: number[], value: number) {
  const index = values.indexOf(value);
  if (index >= 0) values.splice(index, 1);
}
