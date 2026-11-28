import { downsampleAverage } from "./dsp";
import { BAND_EDGES, type SpectralFrames } from "./spectral";
import type { BandName, FrequencyAnalysis } from "./types";

/** Frequency-band overview built from the spectral frames. */
export function analyzeFrequency(frames: SpectralFrames): FrequencyAnalysis {
  const names: BandName[] = ["low", "lowMid", "mid", "highMid", "high"];
  const totals = new Float64Array(names.length);

  for (let b = 0; b < frames.bands.length; b++) {
    const band = frames.bands[b];
    let sum = 0;
    for (let i = 0; i < band.length; i++) sum += band[i];
    totals[b] = sum;
  }

  const grandTotal = totals.reduce((a, b) => a + b, 0) || 1;
  const share = {} as FrequencyAnalysis["share"];
  for (let b = 0; b < names.length; b++) {
    share[names[b]] = Number((totals[b] / grandTotal).toFixed(4));
  }

  const curves: Record<BandName, number[]> = {
    low: [],
    lowMid: [],
    mid: [],
    highMid: [],
    high: [],
  };

  for (let b = 0; b < names.length; b++) {
    const band = frames.bands[b];
    let peak = 0;
    for (let i = 0; i < band.length; i++) if (band[i] > peak) peak = band[i];
    const normalised = new Float32Array(band.length);
    if (peak > 1e-9) {
      for (let i = 0; i < band.length; i++) normalised[i] = band[i] / peak;
    }
    curves[names[b]] = downsampleAverage(normalised, 600);
  }

  let dominantIndex = 0;
  for (let b = 1; b < names.length; b++) if (totals[b] > totals[dominantIndex]) dominantIndex = b;

  return {
    low: curves.low,
    lowMid: curves.lowMid,
    mid: curves.mid,
    highMid: curves.highMid,
    high: curves.high,
    curveDuration: Number((frames.frameCount * frames.hopSeconds).toFixed(3)),
    share,
    dominantBand: names[dominantIndex],
  };
}

export function bandLabel(name: BandName): string {
  const band = BAND_EDGES.find((b) => b.name === name);
  if (!band) return name;
  return `${formatHz(band.low)}–${formatHz(band.high)}`;
}

function formatHz(hz: number): string {
  return hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
}
