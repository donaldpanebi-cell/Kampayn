import { mean, movingAverage, normaliseByPercentile, standardDeviation } from "./dsp";

/**
 * Onset detection.
 *
 * The onset strength signal is the positive spectral flux with a local mean
 * removed (so sustained pads and steady bass drones stop dominating) and then
 * normalised against the track's own 95th percentile.
 */

export interface OnsetEnvelope {
  /** 0..1 normalised onset strength per frame */
  values: Float32Array;
  /** local-mean-subtracted strength before normalisation */
  raw: Float32Array;
}

export function buildOnsetEnvelope(flux: Float32Array, frameRate: number): OnsetEnvelope {
  const smoothRadius = Math.max(1, Math.round(0.02 * frameRate));
  const smoothed = movingAverage(flux, smoothRadius);
  const trendRadius = Math.max(2, Math.round(0.25 * frameRate));
  const trend = movingAverage(smoothed, trendRadius);

  const raw = new Float32Array(flux.length);
  for (let i = 0; i < flux.length; i++) {
    raw[i] = Math.max(0, smoothed[i] - trend[i]);
  }
  return { values: normaliseByPercentile(raw, 95), raw };
}

export interface OnsetPeak {
  frame: number;
  time: number;
  strength: number;
}

export interface PickOnsetsOptions {
  frameRate: number;
  times: Float32Array;
  /** minimum distance between onsets, seconds */
  minGapSeconds?: number;
  /** peak must exceed median + this many standard deviations */
  thresholdSigma?: number;
  /** peak must exceed this absolute floor after normalisation */
  floor?: number;
  maxOnsets?: number;
}

/** Adaptive-threshold peak picker over the onset envelope. */
export function pickOnsets(envelope: Float32Array, options: PickOnsetsOptions): OnsetPeak[] {
  const frameRate = options.frameRate;
  const minGapFrames = Math.max(1, Math.round((options.minGapSeconds ?? 0.045) * frameRate));
  const sigma = options.thresholdSigma ?? 0.6;
  const floor = options.floor ?? 0.045;
  const maxOnsets = options.maxOnsets ?? 6000;

  const avg = mean(envelope);
  const sd = standardDeviation(envelope, avg);
  const adaptive = avg + sigma * sd;
  const neighbourhood = Math.max(1, Math.round(0.012 * frameRate));

  const peaks: OnsetPeak[] = [];
  let lastFrame = -Infinity;

  for (let i = 1; i < envelope.length - 1; i++) {
    const value = envelope[i];
    if (value < floor || value < adaptive) continue;

    let isPeak = true;
    for (let j = i - neighbourhood; j <= i + neighbourhood; j++) {
      if (j < 0 || j >= envelope.length || j === i) continue;
      if (envelope[j] > value) {
        isPeak = false;
        break;
      }
    }
    if (!isPeak) continue;
    if (i - lastFrame < minGapFrames) {
      // Keep the stronger of two peaks that are too close together.
      const previous = peaks[peaks.length - 1];
      if (previous && value > previous.strength) {
        peaks.pop();
        peaks.push({ frame: i, time: options.times[i], strength: value });
        lastFrame = i;
      }
      continue;
    }

    peaks.push({ frame: i, time: options.times[i], strength: value });
    lastFrame = i;
  }

  if (peaks.length > maxOnsets) {
    peaks.sort((a, b) => b.strength - a.strength);
    peaks.length = maxOnsets;
    peaks.sort((a, b) => a.time - b.time);
  }

  return peaks;
}

/** Picks the strongest transients in a narrow band (used for kick/bass detection). */
export function pickBandPeaks(
  values: Float32Array,
  frameRate: number,
  minGapSeconds = 0.1,
): number[] {
  const normalised = normaliseByPercentile(values, 95);
  const avg = mean(normalised);
  const adaptive = avg + 0.5 * standardDeviation(normalised, avg);
  const minGap = Math.max(1, Math.round(minGapSeconds * frameRate));
  const result: number[] = [];
  let last = -Infinity;
  for (let i = 1; i < normalised.length - 1; i++) {
    if (normalised[i] < adaptive || normalised[i] < 0.2) continue;
    if (normalised[i] < normalised[i - 1] || normalised[i] < normalised[i + 1]) continue;
    if (i - last < minGap) continue;
    result.push(i);
    last = i;
  }
  return result;
}
