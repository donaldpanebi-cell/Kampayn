import type { WaveformPeaks } from "./types";

/**
 * Builds a multi-purpose min/max peak pyramid for waveform rendering.
 *
 * Drawing a waveform by reading the raw samples at paint time is too slow for
 * long tracks, and one DOM/canvas element per sample is unthinkable. Instead we
 * pre-reduce the signal into fixed-size buckets that the canvas can index
 * directly.
 */
export function buildWaveformPeaks(
  samples: Float32Array,
  sampleRate: number,
  bucketSamples = 128,
): WaveformPeaks {
  const bucketCount = Math.max(1, Math.ceil(samples.length / bucketSamples));
  const min = new Float32Array(bucketCount);
  const max = new Float32Array(bucketCount);

  for (let bucket = 0; bucket < bucketCount; bucket++) {
    const start = bucket * bucketSamples;
    const end = Math.min(samples.length, start + bucketSamples);
    let lo = 0;
    let hi = 0;
    for (let i = start; i < end; i++) {
      const v = samples[i];
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    min[bucket] = lo;
    max[bucket] = hi;
  }

  return {
    bucketSamples,
    min,
    max,
    sampleRate,
    sampleCount: samples.length,
  };
}
