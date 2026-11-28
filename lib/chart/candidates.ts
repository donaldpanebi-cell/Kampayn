/**
 * Candidate extraction: turns Phase 1 analysis into a pool of musical moments
 * that could become gameplay tiles.
 *
 * Two independent sources are merged:
 *  - tracked pulse beats (`beats` + `beatStrengths`) — the underlying rhythm;
 *  - detected accents (`accents`, derived from real onsets) — what is actually
 *    being played, including syncopations between the beats.
 *
 * An accent that lands on a tracked beat is merged with it (so one tile carries
 * both the pulse and the accent evidence). Accents between beats stay separate
 * and are only usable when the settings allow off-beat detail.
 */
import { clamp01, percentile } from "../analysis/dsp";
import type { AnalysisResult, EnergySection, Onset } from "../analysis/types";
import type { ChartBandMix, ChartEventSource, ChartSettings } from "./types";

export interface ChartCandidate {
  /** seconds, already snapped to the tracked beat when merged */
  time: number;
  source: ChartEventSource;
  accentScore: number;
  /** 0..1 strength of the tracked pulse at this position (0 off-beat) */
  beatStrength: number;
  beatIndex: number | null;
  onBeat: boolean;
  band: ChartBandMix | null;
  /** 0..1 selection salience (musical evidence × energy context) */
  salience: number;
  section: EnergySection["label"] | "unknown";
  /** 0..1 local energy relative to the track's median energy */
  energyRatio: number;
  fromAccent: boolean;
  /** distance in seconds to the nearest tracked beat */
  beatOffset: number;
}

const QUIET_LOCAL_ENERGY = 0.08;

export function buildCandidates(
  analysis: AnalysisResult,
  settings: ChartSettings,
): ChartCandidate[] {
  const duration = analysis.duration;
  const beatPeriod = analysis.beatPeriod > 0 ? analysis.beatPeriod : 0.5;
  // Roughly a 32nd note at 120 BPM; tight enough that hi-hat 16ths stay separate.
  const mergeWindow = Math.min(0.07, Math.max(0.03, beatPeriod * 0.13));

  const onsets = analysis.onsets;
  const findOnset = makeOnsetLookup(onsets);
  const accents = analysis.accents;
  const energyContext = makeEnergyContext(analysis);

  const candidates: ChartCandidate[] = [];
  const usedAccents = new Set<number>();
  let accentCursor = 0;

  for (let b = 0; b < analysis.beats.length; b++) {
    const beatTime = analysis.beats[b];
    if (!Number.isFinite(beatTime)) continue;

    while (
      accentCursor < accents.length &&
      accents[accentCursor].time < beatTime - mergeWindow
    ) {
      accentCursor++;
    }

    let matchedIndex = -1;
    let matchedScore = -1;
    for (let a = accentCursor; a < accents.length; a++) {
      const accent = accents[a];
      if (accent.time > beatTime + mergeWindow) break;
      if (usedAccents.has(a)) continue;
      if (accent.score > matchedScore) {
        matchedIndex = a;
        matchedScore = accent.score;
      }
    }

    const beatStrength = clamp01(analysis.beatStrengths[b] ?? 0);
    if (matchedIndex >= 0) {
      const accent = accents[matchedIndex];
      usedAccents.add(matchedIndex);
      const onset = findOnset(accent.time);
      candidates.push(
        makeCandidate({
          time: beatTime,
          source: accent.kind,
          accentScore: accent.score,
          beatStrength,
          beatIndex: b,
          onBeat: true,
          band: onset ? bandOf(onset) : null,
          beatOffset: 0,
          fromAccent: true,
          energyContext,
          settings,
        }),
      );
    } else {
      const onset = findOnset(beatTime);
      candidates.push(
        makeCandidate({
          time: beatTime,
          source: "beat",
          accentScore: 0,
          beatStrength,
          beatIndex: b,
          onBeat: true,
          band: onset ? bandOf(onset) : null,
          beatOffset: 0,
          fromAccent: false,
          energyContext,
          settings,
        }),
      );
    }
  }

  for (let a = 0; a < accents.length; a++) {
    if (usedAccents.has(a)) continue;
    const accent = accents[a];
    if (!Number.isFinite(accent.time)) continue;
    const onset = findOnset(accent.time);
    const onBeat = accent.beatOffset <= mergeWindow;
    candidates.push(
      makeCandidate({
        time: accent.time,
        source: accent.kind,
        accentScore: accent.score,
        beatStrength: 0,
        beatIndex: null,
        onBeat,
        band: onset ? bandOf(onset) : null,
        beatOffset: accent.beatOffset,
        fromAccent: true,
        energyContext,
        settings,
      }),
    );
  }

  // Two detections at the same instant are one musical moment.
  candidates.sort((a, b) => a.time - b.time || b.salience - a.salience);
  const deduped: ChartCandidate[] = [];
  for (const candidate of candidates) {
    if (candidate.time < 0 || candidate.time > duration - 0.02) continue;
    const previous = deduped[deduped.length - 1];
    if (previous && candidate.time - previous.time < 0.025) {
      if (candidate.salience > previous.salience) deduped[deduped.length - 1] = candidate;
      continue;
    }
    deduped.push(candidate);
  }
  return deduped;
}

interface CandidateInput {
  time: number;
  source: ChartEventSource;
  accentScore: number;
  beatStrength: number;
  beatIndex: number | null;
  onBeat: boolean;
  band: ChartBandMix | null;
  beatOffset: number;
  fromAccent: boolean;
  energyContext: ReturnType<typeof makeEnergyContext>;
  settings: ChartSettings;
}

function makeCandidate(input: CandidateInput): ChartCandidate {
  const { settings, energyContext, onBeat, accentScore, beatStrength } = input;
  const bandFocus = input.band
    ? Math.max(input.band.low, input.band.mid, input.band.high)
    : 0;

  // Musical evidence: accent salience dominates, pulse strength corroborates,
  // band focus adds a little weight to clear percussive hits.
  let salience = 0.55 * accentScore + 0.35 * beatStrength + 0.1 * bandFocus;
  if (!input.fromAccent) {
    // A tracked beat with no matched accent is still real rhythmic evidence,
    // but weaker than an accented hit.
    salience = 0.15 + 0.75 * beatStrength;
  }

  // How strongly the user wants the main pulse favoured over secondary detail.
  if (onBeat) salience += 0.18 * settings.beatPriority;
  else salience += 0.1 * settings.beatPriority * -1 + 0.1 * settings.offbeatInclusion;

  const energyRatio = energyContext.ratioAt(input.time);
  const section = energyContext.sectionAt(input.time);
  // Loud passages can afford more detail; quiet ones should stay sparse.
  const energyFactor = Math.min(1.15, Math.max(0.6, 0.55 + 0.55 * energyRatio));
  salience *= energyFactor;
  if (section === "quiet") salience *= 0.7;

  return {
    time: Number(input.time.toFixed(3)),
    source: input.source,
    accentScore: Number(clamp01(accentScore).toFixed(3)),
    beatStrength: Number(clamp01(beatStrength).toFixed(3)),
    beatIndex: input.beatIndex,
    onBeat,
    band: input.band,
    salience: Number(clamp01(salience).toFixed(4)),
    section,
    energyRatio: Number(energyRatio.toFixed(3)),
    fromAccent: input.fromAccent,
    beatOffset: Number(input.beatOffset.toFixed(3)),
  };
}

function bandOf(onset: Onset): ChartBandMix {
  return {
    low: Number(onset.low.toFixed(3)),
    mid: Number(onset.mid.toFixed(3)),
    high: Number(onset.high.toFixed(3)),
  };
}

/** Nearest onset within 50 ms, used for band character only. */
function makeOnsetLookup(onsets: Onset[]): (time: number) => Onset | null {
  return (time: number) => {
    if (onsets.length === 0) return null;
    let lo = 0;
    let hi = onsets.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (onsets[mid].time < time) lo = mid + 1;
      else hi = mid;
    }
    let best: Onset | null = null;
    let bestDistance = 0.05;
    for (const index of [lo - 1, lo, lo + 1]) {
      const onset = onsets[index];
      if (!onset) continue;
      const distance = Math.abs(onset.time - time);
      if (distance <= bestDistance) {
        best = onset;
        bestDistance = distance;
      }
    }
    return best;
  };
}

function makeEnergyContext(analysis: AnalysisResult) {
  const curve = analysis.energy.curve;
  const curveDuration = analysis.energy.curveDuration || analysis.duration || 1;
  const median = Math.max(0.02, percentile(curve, 50));

  const ratioAt = (time: number) => {
    if (curve.length < 2) return 1;
    const position = (time / Math.max(0.001, curveDuration)) * (curve.length - 1);
    const index = Math.min(curve.length - 1, Math.max(0, Math.round(position)));
    return clamp01(curve[index] / median);
  };

  const sectionAt = (time: number): EnergySection["label"] | "unknown" => {
    for (const section of analysis.energy.sections) {
      if (time >= section.start && time < section.end) return section.label;
    }
    return "unknown";
  };

  return { ratioAt, sectionAt, isQuiet: (t: number) => sectionAt(t) === "quiet" };
}

export function isQuietCandidate(candidate: ChartCandidate): boolean {
  return candidate.section === "quiet";
}

export function isNearSilence(candidate: ChartCandidate): boolean {
  return candidate.energyRatio < QUIET_LOCAL_ENERGY;
}

