import { clamp } from "./dsp";

/**
 * Tempo (BPM) estimation.
 *
 * Autocorrelation of the onset envelope, with a harmonic-sum enhancement so a
 * track whose beats are subdividied does not halve its octave, plus a gentle
 * preference for 60–180 BPM (where most gameplay-friendly music sits) and
 * parabolic interpolation of the winning lag for sub-frame accuracy.
 */

export interface TempoEstimate {
  bpm: number;
  /** 0..1, peak height relative to the envelope's zero-lag energy */
  confidence: number;
  /** lag in frames between beats */
  periodFrames: number;
}

export interface TempoOptions {
  frameRate: number;
  minBpm?: number;
  maxBpm?: number;
}

export function estimateTempo(envelope: Float32Array, options: TempoOptions): TempoEstimate {
  const frameRate = options.frameRate;
  const minBpm = options.minBpm ?? 55;
  const maxBpm = options.maxBpm ?? 200;

  const n = envelope.length;
  if (n < frameRate * 2) {
    return { bpm: 0, confidence: 0, periodFrames: 0 };
  }

  // Mean-removed envelope keeps the autocorrelation unbiased by silence.
  let avg = 0;
  for (let i = 0; i < n; i++) avg += envelope[i];
  avg /= n;
  const centred = new Float32Array(n);
  let energy = 0;
  for (let i = 0; i < n; i++) {
    const v = envelope[i] - avg;
    centred[i] = v;
    energy += v * v;
  }
  if (energy <= 1e-9) return { bpm: 0, confidence: 0, periodFrames: 0 };

  const minLag = Math.max(2, Math.floor((60 / maxBpm) * frameRate));
  const maxLag = Math.min(n - 2, Math.ceil((60 / minBpm) * frameRate));
  if (maxLag <= minLag) return { bpm: 0, confidence: 0, periodFrames: 0 };

  /** normalised autocorrelation r(lag) */
  const ac = new Float32Array(maxLag + 1);
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    const limit = n - lag;
    for (let i = 0; i < limit; i++) sum += centred[i] * centred[i + lag];
    ac[lag] = sum / (limit * Math.max(1e-9, energy / n));
  }

  const harmonicSum = (lag: number): number => {
    let total = 0;
    let weight = 0;
    for (let h = 1; h <= 3; h++) {
      const l = lag * h;
      if (l > maxLag) break;
      const w = 1 / h;
      total += w * ac[Math.round(l)];
      weight += w;
    }
    return weight > 0 ? total / weight : 0;
  };

  const score = new Float32Array(maxLag + 1);
  let bestLag = minLag;
  let bestScore = -Infinity;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const bpm = (60 * frameRate) / lag;
    // Log-gaussian tempo preference centred on 120 BPM.
    const preference = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 120) / 0.85, 2));
    const value = harmonicSum(lag) * preference;
    score[lag] = value;
    if (value > bestScore) {
      bestScore = value;
      bestLag = lag;
    }
  }

  // Pick the best local peak instead of a shoulder of a plateau.
  if (bestLag > minLag && bestLag < maxLag) {
    if (score[bestLag - 1] > bestScore) bestLag -= 1;
    else if (score[bestLag + 1] > bestScore) bestLag += 1;
  }

  let refined = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = score[bestLag - 1];
    const y1 = score[bestLag];
    const y2 = score[bestLag + 1];
    const denominator = y0 - 2 * y1 + y2;
    if (Math.abs(denominator) > 1e-9) {
      const shift = (0.5 * (y0 - y2)) / denominator;
      if (Math.abs(shift) < 1) refined = bestLag + shift;
    }
  }

  // Recentre obvious octave errors toward the physically plausible range.
  let bpm = (60 * frameRate) / refined;
  while (bpm > 190) bpm /= 2;
  while (bpm < 60) bpm *= 2;

  const periodFrames = (60 / bpm) * frameRate;

  return {
    bpm: Number(bpm.toFixed(2)),
    confidence: clamp(bestScore, 0, 1),
    periodFrames,
  };
}
