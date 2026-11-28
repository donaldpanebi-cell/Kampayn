import { clamp01, percentile } from "./dsp";
import type { Accent, AccentKind, BeatEventCandidate, Onset } from "./types";

/**
 * Musical accent scoring.
 *
 * A detection is interesting for chart authoring when several independent
 * signals agree: a strong transient, proximity to the tracked pulse, strong
 * band-specific content (kick low end / snare & hat high end) and a change in
 * overall energy. Nothing here is a regular grid — every accent comes from a
 * detected onset.
 */

export interface AccentOptions {
  onsets: Onset[];
  lowFlux: Float32Array;
  highFlux: Float32Array;
  onsetEnvelope: Float32Array;
  rms: Float32Array;
  frameRate: number;
  beats: number[];
  beatOffsetFor: (time: number) => number;
  duration: number;
}

export interface AccentAnalysis {
  accents: Accent[];
  events: BeatEventCandidate[];
}

export function buildAccents(options: AccentOptions): AccentAnalysis {
  const { onsets, beats, frameRate } = options;
  if (onsets.length === 0) return { accents: [], events: [] };

  const lowPeak = Math.max(1e-9, percentile(options.lowFlux, 95));
  const highPeak = Math.max(1e-9, percentile(options.highFlux, 95));
  const rmsTrendRadius = Math.max(2, Math.round(0.45 * frameRate));

  const accents: Accent[] = onsets.map((onset) => {
    const frame = Math.min(
      options.onsetEnvelope.length - 1,
      Math.max(0, Math.round(onset.time * frameRate)),
    );

    const lowEnergy = clamp01(options.lowFlux[frame] / lowPeak);
    const highEnergy = clamp01(options.highFlux[frame] / highPeak);

    // Energy change over ~0.45s, compared with the preceding window.
    const window = Math.min(frame, rmsTrendRadius);
    let before = 0;
    let after = 0;
    for (let i = 1; i <= rmsTrendRadius; i++) {
      before += options.rms[Math.max(0, frame - window - i)] ?? 0;
      after += options.rms[Math.min(options.rms.length - 1, frame + i)] ?? 0;
    }
    const beforeAvg = before / Math.max(1, rmsTrendRadius);
    const afterAvg = after / Math.max(1, rmsTrendRadius);
    const energyJump = clamp01(
      (afterAvg - beforeAvg) / Math.max(beforeAvg, 1e-6) / 1.5 + 0.5,
    );

    const beatOffset = options.beatOffsetFor(onset.time);
    // 90 ms is roughly a 1/16 note at 160 BPM — close enough to feel "on the pulse".
    const beatAlign = beats.length === 0 ? 0 : Math.exp(-0.5 * Math.pow(beatOffset / 0.09, 2));

    const bandDominance = Math.max(lowEnergy, highEnergy);
    const score = clamp01(
      0.4 * onset.strength +
        0.24 * beatAlign +
        0.22 * bandDominance +
        0.14 * energyJump,
    );

    return {
      time: Number(onset.time.toFixed(3)),
      score: Number(score.toFixed(3)),
      kind: classify(onset, lowEnergy, highEnergy),
      beatOffset: Number(beatOffset.toFixed(3)),
    };
  });

  // Dedupe accents that landed in the same analysis neighbourhood.
  accents.sort((a, b) => a.time - b.time);
  const deduped: Accent[] = [];
  for (const accent of accents) {
    const previous = deduped[deduped.length - 1];
    if (previous && accent.time - previous.time < 0.03) {
      if (accent.score > previous.score) deduped[deduped.length - 1] = accent;
      continue;
    }
    deduped.push(accent);
  }

  const events = selectCandidates(deduped, options.duration);
  return { accents: deduped, events };
}

function classify(onset: Onset, lowEnergy: number, highEnergy: number): AccentKind {
  if (lowEnergy > 0.55 && lowEnergy > highEnergy * 1.25) return "kick";
  if (highEnergy > 0.5 && highEnergy > lowEnergy * 1.2) {
    return onset.mid > 0.45 ? "snare" : "hat";
  }
  if (onset.mid > 0.55) return "tonal";
  return "accent";
}

/**
 * Candidate gameplay events: the salience-ranked subset of accents with a
 * minimum spacing so Phase 2 gets playable, non-overlapping anchors.
 */
export function selectCandidates(accents: Accent[], duration: number): BeatEventCandidate[] {
  if (accents.length === 0) return [];

  const threshold = Math.max(0.42, percentile(accents.map((a) => a.score), 70));
  const minSpacing = duration > 240 ? 0.11 : 0.09;

  const ranked = [...accents].sort((a, b) => b.score - a.score || a.time - b.time);
  const chosen: Accent[] = [];
  const occupied: number[] = [];

  for (const accent of ranked) {
    if (accent.score < threshold) break;
    let conflicts = false;
    for (const time of occupied) {
      if (Math.abs(time - accent.time) < minSpacing) {
        conflicts = true;
        break;
      }
    }
    if (conflicts) continue;
    chosen.push(accent);
    occupied.push(accent.time);
  }

  return chosen
    .sort((a, b) => a.time - b.time)
    .map((accent) => ({
      time: accent.time,
      score: accent.score,
      kind: accent.kind,
      onBeat: accent.beatOffset <= 0.06,
    }));
}
