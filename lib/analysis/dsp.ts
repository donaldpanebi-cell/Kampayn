/** Small numeric helpers shared by the analysis stages (no browser APIs). */

export function hannWindow(size: number): Float32Array {
  const w = new Float32Array(size);
  for (let i = 0; i < size; i++) {
    w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size);
  }
  return w;
}

/**
 * Box-average decimation. Crude but effective anti-aliasing for feature
 * extraction; the audio used for playback is never decimated.
 */
export function decimate(samples: Float32Array, factor: number): Float32Array {
  if (factor <= 1) return samples;
  const outLength = Math.floor(samples.length / factor);
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    let sum = 0;
    const base = i * factor;
    for (let j = 0; j < factor; j++) sum += samples[base + j];
    out[i] = sum / factor;
  }
  return out;
}

export function mean(values: ArrayLike<number>): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) sum += values[i];
  return sum / values.length;
}

export function standardDeviation(values: ArrayLike<number>, avg?: number): number {
  if (values.length === 0) return 0;
  const m = avg ?? mean(values);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const d = values[i] - m;
    sum += d * d;
  }
  return Math.sqrt(sum / values.length);
}

export function percentile(values: ArrayLike<number>, p: number): number {
  if (values.length === 0) return 0;
  const copy = Float32Array.from(values as ArrayLike<number>);
  copy.sort();
  const index = Math.min(copy.length - 1, Math.max(0, Math.round((p / 100) * (copy.length - 1))));
  return copy[index];
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** Simple centred moving average with a mirrored edge policy. */
export function movingAverage(values: Float32Array, radius: number): Float32Array {
  if (radius <= 0) return Float32Array.from(values);
  const n = values.length;
  const out = new Float32Array(n);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + values[i];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - radius);
    const hi = Math.min(n - 1, i + radius);
    out[i] = (prefix[hi + 1] - prefix[lo]) / (hi - lo + 1);
  }
  return out;
}

/** Divides through by a high percentile so curves are comparable between tracks. */
export function normaliseByPercentile(values: Float32Array, p = 95): Float32Array {
  const scale = percentile(values, p);
  const out = new Float32Array(values.length);
  if (scale <= 1e-9) return out;
  for (let i = 0; i < values.length; i++) out[i] = clamp01(values[i] / scale);
  return out;
}

export function amplitudeToDb(amplitude: number): number {
  return 20 * Math.log10(Math.max(amplitude, 1e-6));
}

/** Reduces a curve to at most `target` points by max-pooling (keeps transients). */
export function downsampleCurve(values: Float32Array, target: number): number[] {
  const n = values.length;
  if (n <= target) return Array.from(values, (v) => Number(v.toFixed(4)));
  const out: number[] = new Array(target);
  const bucket = n / target;
  for (let i = 0; i < target; i++) {
    const start = Math.floor(i * bucket);
    const end = Math.min(n, Math.max(start + 1, Math.floor((i + 1) * bucket)));
    let best = 0;
    for (let j = start; j < end; j++) if (values[j] > best) best = values[j];
    out[i] = Number(best.toFixed(4));
  }
  return out;
}

/** Reduces a curve to at most `target` points by averaging (keeps trends). */
export function downsampleAverage(values: Float32Array, target: number): number[] {
  const n = values.length;
  if (n <= target) return Array.from(values, (v) => Number(v.toFixed(4)));
  const out: number[] = new Array(target);
  const bucket = n / target;
  for (let i = 0; i < target; i++) {
    const start = Math.floor(i * bucket);
    const end = Math.min(n, Math.max(start + 1, Math.floor((i + 1) * bucket)));
    let sum = 0;
    for (let j = start; j < end; j++) sum += values[j];
    out[i] = Number((sum / (end - start)).toFixed(4));
  }
  return out;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00.0";
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  const tenths = Math.floor((seconds - total) * 10);
  return `${minutes}:${secs.toString().padStart(2, "0")}.${tenths}`;
}
