import { FFT } from "./fft";
import { hannWindow } from "./dsp";

/** STFT-ish feature extraction: one pass over the whole signal. */

export const BAND_EDGES: ReadonlyArray<{ name: string; low: number; high: number }> = [
  { name: "low", low: 20, high: 150 },
  { name: "lowMid", low: 150, high: 500 },
  { name: "mid", low: 500, high: 2000 },
  { name: "highMid", low: 2000, high: 6000 },
  { name: "high", low: 6000, high: 11000 },
];

export interface SpectralFrames {
  frameCount: number;
  sampleRate: number;
  frameSize: number;
  hopSize: number;
  hopSeconds: number;
  /** centre time of each frame in seconds */
  times: Float32Array;
  /** per-band summed magnitude per frame (5 arrays, frameCount long) */
  bands: Float32Array[];
  /** broadband positive spectral flux, raw (un-normalised) */
  flux: Float32Array;
  /** positive spectral flux restricted to the low band */
  lowFlux: Float32Array;
  /** positive spectral flux restricted to the high band */
  highFlux: Float32Array;
  /** frame RMS in the time domain */
  rms: Float32Array;
}

export interface SpectralOptions {
  sampleRate: number;
  frameSize?: number;
  hopSize?: number;
  duration: number;
}

/**
 * Computes spectral flux, per-band energy and RMS for every frame.
 * Pure CPU work — intended to run inside the analysis worker.
 */
export function computeSpectralFrames(
  samples: Float32Array,
  options: SpectralOptions,
  onProgress?: (fraction: number) => void,
): SpectralFrames {
  const sampleRate = options.sampleRate;
  const frameSize = options.frameSize ?? 2048;
  const hopSize = options.hopSize ?? 512;
  const fft = new FFT(frameSize);
  const window = hannWindow(frameSize);
  const bins = frameSize >> 1;
  const binHz = sampleRate / frameSize;

  const frameCount = Math.max(1, Math.floor((samples.length - frameSize) / hopSize) + 1);
  const times = new Float32Array(frameCount);
  const bandArrays = BAND_EDGES.map(() => new Float32Array(frameCount));
  const flux = new Float32Array(frameCount);
  const lowFlux = new Float32Array(frameCount);
  const highFlux = new Float32Array(frameCount);
  const rms = new Float32Array(frameCount);

  const bandRanges = BAND_EDGES.map((band) => {
    const from = Math.max(1, Math.floor(band.low / binHz));
    const to = Math.min(bins - 1, Math.ceil(Math.min(band.high, sampleRate / 2) / binHz));
    return { from, to: Math.max(from + 1, to) };
  });

  const lowBinEnd = Math.min(bins - 1, Math.ceil(1500 / binHz));
  const highBinStart = Math.max(1, Math.floor(2000 / binHz));

  const magnitudes = new Float32Array(bins);
  const previous = new Float32Array(bins);
  const windowed = new Float32Array(frameSize);
  const progressEvery = Math.max(1, Math.floor(frameCount / 60));

  for (let frame = 0; frame < frameCount; frame++) {
    const offset = frame * hopSize;
    let sumSquares = 0;
    for (let i = 0; i < frameSize; i++) {
      const sample = samples[offset + i] ?? 0;
      sumSquares += sample * sample;
      windowed[i] = sample * window[i];
    }
    rms[frame] = Math.sqrt(sumSquares / frameSize);
    fft.magnitude(windowed, magnitudes);

    let totalFlux = 0;
    let low = 0;
    let high = 0;
    for (let bin = 1; bin < bins; bin++) {
      const difference = magnitudes[bin] - previous[bin];
      if (difference > 0) {
        totalFlux += difference;
        if (bin <= lowBinEnd) low += difference;
        if (bin >= highBinStart) high += difference;
      }
      previous[bin] = magnitudes[bin];
    }

    for (let b = 0; b < bandRanges.length; b++) {
      const { from, to } = bandRanges[b];
      let sum = 0;
      for (let bin = from; bin < to; bin++) sum += magnitudes[bin];
      bandArrays[b][frame] = sum / (to - from);
    }

    flux[frame] = totalFlux / bins;
    lowFlux[frame] = low / Math.max(1, lowBinEnd);
    highFlux[frame] = high / Math.max(1, bins - highBinStart);
    times[frame] = Math.min(options.duration, (offset + frameSize / 2) / sampleRate);

    if (onProgress && frame % progressEvery === 0) onProgress(frame / frameCount);
  }

  return {
    frameCount,
    sampleRate,
    frameSize,
    hopSize,
    hopSeconds: hopSize / sampleRate,
    times,
    bands: bandArrays,
    flux,
    lowFlux,
    highFlux,
    rms,
  };
}
