import { amplitudeToDb, downsampleAverage, mean, movingAverage, percentile } from "./dsp";
import type { EnergyAnalysis, EnergySection } from "./types";

/**
 * Energy analysis: short-term RMS envelope plus a simple loudness-section
 * segmentation so quieter and louder passages are visible on the timeline.
 */
export function analyzeEnergy(
  rms: Float32Array,
  frameRate: number,
  duration: number,
): EnergyAnalysis {
  const smoothRadius = Math.max(1, Math.round(0.12 * frameRate));
  const smoothed = movingAverage(rms, smoothRadius);

  const peak = Math.max(1e-6, percentile(smoothed, 99));
  const curve = new Float32Array(smoothed.length);
  for (let i = 0; i < smoothed.length; i++) {
    curve[i] = Math.min(1, Math.sqrt(smoothed[i] / peak));
  }

  const scale = 1 / frameRate;
  // 2-second blocks are a good compromise between stability and detail.
  const blockSeconds = 2;
  const blockFrames = Math.max(1, Math.round(blockSeconds * frameRate));
  const blockCount = Math.max(1, Math.floor(smoothed.length / blockFrames));
  const blocks: number[] = [];
  for (let b = 0; b < blockCount; b++) {
    let sum = 0;
    const start = b * blockFrames;
    const end = Math.min(smoothed.length, start + blockFrames);
    for (let i = start; i < end; i++) sum += smoothed[i] * smoothed[i];
    blocks.push(Math.sqrt(sum / (end - start)));
  }

  const overall = Math.max(1e-6, mean(blocks));
  const overallDb = amplitudeToDb(overall);

  // Segment where the block loudness leaves a ±3.5 dB band around the median.
  const median = Math.max(1e-6, percentile(Float32Array.from(blocks), 50));
  const boundaries: number[] = [0];
  let currentLevel = classify(blocks[0] ?? median, median);

  for (let b = 1; b < blocks.length; b++) {
    const level = classify(blocks[b], median);
    if (level !== currentLevel) {
      const time = b * blockSeconds;
      const lastBoundary = boundaries[boundaries.length - 1];
      if (time - lastBoundary >= 3.5) {
        boundaries.push(time);
        currentLevel = level;
      }
    }
  }
  boundaries.push(Math.max(duration, blockCount * blockSeconds));

  const sections: EnergySection[] = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const start = Math.min(boundaries[i], duration);
    const end = Math.min(boundaries[i + 1], duration);
    if (end - start < 0.25) continue;
    let sum = 0;
    let count = 0;
    for (let b = 0; b < blocks.length; b++) {
      const t = b * blockSeconds + blockSeconds / 2;
      if (t >= start && t < end) {
        sum += blocks[b] * blocks[b];
        count++;
      }
    }
    const blockRms = Math.max(1e-6, Math.sqrt(sum / Math.max(1, count)));
    sections.push({
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      loudnessDb: Number(amplitudeToDb(blockRms).toFixed(1)),
      label: classify(blockRms, median),
    });
  }

  if (sections.length === 0) {
    sections.push({
      start: 0,
      end: Number(duration.toFixed(2)),
      loudnessDb: Number(overallDb.toFixed(1)),
      label: "medium",
    });
  }

  const floorDb = amplitudeToDb(Math.max(1e-6, Math.min(...blocks, overall)));
  const peakDb = amplitudeToDb(Math.max(...blocks, overall));

  return {
    curve: downsampleAverage(curve, 900),
    curveDuration: Number((smoothed.length * scale).toFixed(3)),
    averageDb: Number(overallDb.toFixed(1)),
    peakDb: Number(peakDb.toFixed(1)),
    dynamicRangeDb: Number(Math.max(0, peakDb - floorDb).toFixed(1)),
    sections,
  };
}

function classify(value: number, median: number): EnergySection["label"] {
  const db = amplitudeToDb(Math.max(value, 1e-6)) - amplitudeToDb(Math.max(median, 1e-6));
  if (db < -4) return "quiet";
  if (db > 3.5) return "loud";
  return "medium";
}
