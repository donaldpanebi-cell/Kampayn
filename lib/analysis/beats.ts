/**
 * Beat tracking via dynamic programming (after D. Ellis, "Beat Tracking by
 * Dynamic Programming", 2007).
 *
 * Unlike a fixed BPM grid this follows the actual strength of the onset
 * envelope, tolerates small tempo drift and can skip a beat when the audio
 * genuinely has none, while a transition penalty keeps the pulse coherent.
 */

export interface BeatTrackResult {
  /** beat times in seconds */
  beats: number[];
  /** 0..1 onset-envelope strength at each beat */
  strengths: number[];
}

export interface BeatTrackOptions {
  frameRate: number;
  periodFrames: number;
  times: Float32Array;
  /**
   * Penalty weight for deviating from the estimated period. Tuned so that
   * half/double-time subdivisions of the pulse are rejected while small tempo
   * drift is still allowed. Defaults to 4.
   */
  tightness?: number;
}

export function trackBeats(
  envelope: Float32Array,
  options: BeatTrackOptions,
): BeatTrackResult {
  const n = envelope.length;
  const period = Math.max(2, options.periodFrames);
  if (n === 0 || !Number.isFinite(period) || period < 2) {
    return { beats: [], strengths: [] };
  }

  const tightness = options.tightness ?? 4;
  const score = new Float64Array(n).fill(-Infinity);
  const backlink = new Int32Array(n).fill(-1);

  const minInterval = Math.max(1, Math.round(period * 0.6));
  const maxInterval = Math.max(minInterval + 1, Math.round(period * 1.8));

  for (let i = 0; i < n; i++) {
    const local = envelope[i];
    let best = -Infinity;
    let bestFrom = -1;
    const from = i - maxInterval;
    const to = i - minInterval;
    for (let j = Math.max(0, from); j <= to; j++) {
      if (score[j] === -Infinity) continue;
      const ratio = (i - j) / period;
      const transition = score[j] - tightness * Math.pow(Math.log(ratio), 2);
      if (transition > best) {
        best = transition;
        bestFrom = j;
      }
    }
    if (bestFrom === -1) {
      // Start a new chain: the first beat is scored from the envelope alone.
      score[i] = local;
      backlink[i] = -1;
    } else {
      score[i] = local + best;
      backlink[i] = bestFrom;
    }
  }

  // Best chain must end in the final third of the track, preferring loud ends.
  let end = -1;
  let endScore = -Infinity;
  const searchStart = Math.floor(n * 0.66);
  for (let i = Math.max(0, searchStart); i < n; i++) {
    if (score[i] > endScore) {
      endScore = score[i];
      end = i;
    }
  }
  if (end === -1) return { beats: [], strengths: [] };

  const frames: number[] = [];
  let cursor = end;
  while (cursor >= 0) {
    frames.push(cursor);
    cursor = backlink[cursor];
  }
  frames.reverse();

  const beats: number[] = [];
  const strengths: number[] = [];
  for (const frame of frames) {
    const time = options.times[Math.min(frame, options.times.length - 1)];
    if (beats.length > 0 && time - beats[beats.length - 1] < 0.05) {
      continue;
    }
    beats.push(time);
    strengths.push(Number(envelope[frame].toFixed(4)));
  }

  return { beats, strengths };
}

/**
 * Aligns the tracked beat chain to the strongest pulse positions.
 *
 * Dynamic programming can lock onto a subdivision (usually hi-hats), which
 * leaves the tempo and beat count correct but the phase wrong. Testing a range
 * of whole-sequence shifts and keeping the one with the most pulse energy fixes
 * that without making the grid rigid.
 */
export function refineBeatPhase(
  beats: number[],
  envelope: Float32Array,
  frameRate: number,
  period: number,
): number[] {
  if (beats.length < 2 || period <= 0) return beats;
  const last = envelope.length - 1;
  const sampleAt = (time: number) => {
    const position = time * frameRate;
    const low = Math.floor(position);
    const high = low + 1;
    const fraction = position - low;
    const a = envelope[Math.min(last, Math.max(0, low))] ?? 0;
    const b = envelope[Math.min(last, Math.max(0, high))] ?? 0;
    return a * (1 - fraction) + b * fraction;
  };

  const steps = 40;
  let bestShift = 0;
  let bestScore = -Infinity;
  for (let step = 0; step <= steps; step++) {
    const shift = -period / 2 + (period * step) / steps;
    let score = 0;
    for (const beat of beats) score += sampleAt(beat + shift);
    score /= beats.length;
    // Prefer the smallest correction that does the job.
    score -= 0.1 * (Math.abs(shift) / period);
    if (score > bestScore) {
      bestScore = score;
      bestShift = shift;
    }
  }

  if (Math.abs(bestShift) < 0.005) return beats;
  return beats
    .map((beat) => beat + bestShift)
    .filter((beat) => beat >= 0)
    .map((beat) => Number(beat.toFixed(3)));
}

/** Pulse energy at a list of beat positions, used for strength display. */
export function beatStrengthsAt(
  beats: number[],
  envelope: Float32Array,
  frameRate: number,
): number[] {
  const last = envelope.length - 1;
  return beats.map((beat) => {
    const index = Math.round(beat * frameRate);
    const value = envelope[Math.min(last, Math.max(0, index))] ?? 0;
    return Number(value.toFixed(4));
  });
}

/** Nearest beat distance in seconds for a given time. */
export function distanceToNearestBeat(beats: number[], time: number): number {
  if (beats.length === 0) return Number.POSITIVE_INFINITY;
  let lo = 0;
  let hi = beats.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (beats[mid] < time) lo = mid + 1;
    else hi = mid;
  }
  const right = beats[lo];
  const left = lo > 0 ? beats[lo - 1] : right;
  return Math.min(Math.abs(time - right), Math.abs(time - left));
}
