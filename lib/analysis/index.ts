import { BAND_EDGES, computeSpectralFrames } from "./spectral";
import { buildOnsetEnvelope, pickOnsets } from "./onsets";
import { estimateTempo } from "./tempo";
import { beatStrengthsAt, distanceToNearestBeat, refineBeatPhase, trackBeats } from "./beats";
import { analyzeEnergy } from "./energy";
import { analyzeFrequency } from "./frequency";
import { buildAccents } from "./accents";
import { clamp01, decimate, downsampleCurve, percentile } from "./dsp";
import type { AnalysisProgress, AnalysisResult, Onset } from "./types";

export const ANALYZER_VERSION = "0.1.0";

/**
 * Analysis sample rate ceiling. Most music is 44.1/48 kHz so it is analysed at
 * full rate; only very high-rate sources (96 kHz+) are decimated. Decimating
 * 44.1 kHz material measurably lost hi-hat transients during testing.
 */
const TARGET_ANALYSIS_RATE = 48000;
const FRAME_SIZE = 2048;
const HOP_SIZE = 512;

export interface RunAnalysisOptions {
  /** mono mixdown at the original sample rate */
  samples: Float32Array;
  sampleRate: number;
  duration: number;
  onProgress?: (update: AnalysisProgress) => void;
}

/**
 * The full Phase 1 analysis pipeline.
 *
 * This is deliberately framework-free and runs synchronously on whatever
 * thread calls it — in the app that thread is the analysis Web Worker.
 */
export function runAnalysis(options: RunAnalysisOptions): AnalysisResult {
  const report = (progress: number, stage: AnalysisProgress["stage"], label: string) => {
    options.onProgress?.({ progress: clamp01(progress), stage, label });
  };

  const { samples, sampleRate } = options;
  const duration = Math.max(options.duration, samples.length / sampleRate);

  report(0.02, "decoding", "Preparing audio");
  if (!Number.isFinite(duration) || samples.length < sampleRate * 0.75) {
    throw new Error("This track is too short to analyse. Load at least one second of audio.");
  }

  // Reject silence instead of inventing a result from noise.
  let peakAmplitude = 0;
  for (let i = 0; i < samples.length; i += 64) {
    const value = Math.abs(samples[i]);
    if (value > peakAmplitude) peakAmplitude = value;
  }
  if (peakAmplitude < 0.0005) {
    throw new Error(
      "This track is effectively silent, so there is nothing to analyse. Check the file and try again.",
    );
  }

  const factor = Math.max(1, Math.round(sampleRate / TARGET_ANALYSIS_RATE));
  const analysisSamples = decimate(samples, factor);
  const analysisSampleRate = sampleRate / factor;

  report(0.05, "spectral", "Analysing spectrum");
  const frames = computeSpectralFrames(
    analysisSamples,
    {
      sampleRate: analysisSampleRate,
      frameSize: FRAME_SIZE,
      hopSize: HOP_SIZE,
      duration,
    },
    (fraction) => report(0.05 + fraction * 0.5, "spectral", "Analysing spectrum"),
  );

  const frameRate = frames.sampleRate / frames.hopSize;
  const warnings: string[] = [];

  report(0.58, "onsets", "Picking transients");
  const envelope = buildOnsetEnvelope(frames.flux, frameRate);

  // The tactus is carried by low-band attacks (kick / bass) far more reliably
  // than by hats, so tempo and beat tracking use a pulse envelope that leans on
  // the low band. Onset detection keeps the broadband envelope.
  const lowEnvelope = buildOnsetEnvelope(frames.lowFlux, frameRate);
  const lowBandPresent =
    percentile(frames.lowFlux, 95) > percentile(frames.flux, 95) * 0.02;
  const lowWeight = lowBandPresent ? 0.62 : 0;
  const pulse = new Float32Array(envelope.values.length);
  let pulsePeak = 0;
  for (let i = 0; i < pulse.length; i++) {
    pulse[i] = lowWeight * lowEnvelope.values[i] + (1 - lowWeight) * envelope.values[i];
    if (pulse[i] > pulsePeak) pulsePeak = pulse[i];
  }
  if (pulsePeak > 1e-9) {
    for (let i = 0; i < pulse.length; i++) pulse[i] /= pulsePeak;
  }

  const peaks = pickOnsets(envelope.values, {
    frameRate,
    times: frames.times,
    minGapSeconds: 0.045,
    thresholdSigma: 0.55,
    floor: 0.05,
  });

  report(0.68, "tempo", "Estimating tempo");
  const tempo = estimateTempo(pulse, { frameRate, minBpm: 55, maxBpm: 200 });

  report(0.76, "beats", "Tracking pulse");
  const beatTrack =
    tempo.periodFrames > 0
      ? trackBeats(pulse, {
          frameRate,
          periodFrames: tempo.periodFrames,
          times: frames.times,
        })
      : { beats: [], strengths: [] };

  const beatPeriodSeconds = tempo.bpm > 0 ? 60 / tempo.bpm : 0;
  const refinedBeats =
    beatPeriodSeconds > 0
      ? refineBeatPhase(beatTrack.beats, pulse, frameRate, beatPeriodSeconds)
      : beatTrack.beats;
  const beatStrengths =
    beatPeriodSeconds > 0
      ? beatStrengthsAt(refinedBeats, pulse, frameRate)
      : beatTrack.strengths;

  report(0.84, "accents", "Measuring energy");
  const energy = analyzeEnergy(frames.rms, frameRate, duration);
  const frequency = analyzeFrequency(frames);

  // Onset band character: each band is normalised against its own 95th
  // percentile, then expressed as a share so every onset sums to 1.
  const lowBand = frames.bands[0];
  const midBand = frames.bands[2];
  const highBand = frames.bands[4];
  const lowScale = Math.max(1e-9, percentile(lowBand, 95));
  const midScale = Math.max(1e-9, percentile(midBand, 95));
  const highScale = Math.max(1e-9, percentile(highBand, 95));

  const onsets: Onset[] = peaks.map((peak) => {
    const frame = Math.min(frames.frameCount - 1, peak.frame);
    const lowRaw = lowBand[frame] / lowScale;
    const midRaw = midBand[frame] / midScale;
    const highRaw = highBand[frame] / highScale;
    const total = lowRaw + midRaw + highRaw || 1;
    return {
      time: Number(peak.time.toFixed(3)),
      strength: Number(peak.strength.toFixed(3)),
      low: Number((lowRaw / total).toFixed(3)),
      mid: Number((midRaw / total).toFixed(3)),
      high: Number((highRaw / total).toFixed(3)),
    };
  });

  report(0.92, "accents", "Scoring accents");
  const { accents, events } = buildAccents({
    onsets,
    lowFlux: frames.lowFlux,
    highFlux: frames.highFlux,
    onsetEnvelope: envelope.values,
    rms: frames.rms,
    frameRate,
    beats: refinedBeats,
    beatOffsetFor: (time) => distanceToNearestBeat(refinedBeats, time),
    duration,
  });

  if (tempo.confidence < 0.12 || tempo.bpm <= 0) {
    warnings.push(
      "Tempo confidence is low — the track may be free-time or very sparse. Beat markers are a best guess.",
    );
  }
  if (refinedBeats.length < 4) {
    warnings.push("Fewer than four beats were tracked; treat the pulse layer with care.");
  }
  if (onsets.length === 0) {
    warnings.push("No clear transients were found; accents cannot be scored reliably for this audio.");
  }
  if (frequency.dominantBand === "low" && frequency.share.low > 0.6) {
    warnings.push("Low frequencies dominate this mix, which can mask mid/high transients.");
  }
  if (factor > 1) {
    warnings.push(
      `Feature extraction ran at ${Math.round(analysisSampleRate)} Hz (decimated from ${sampleRate} Hz) to keep long tracks responsive; very high-frequency content is approximate.`,
    );
  }

  report(1, "done", "Analysis complete");

  return {
    analyzerVersion: ANALYZER_VERSION,
    duration: Number(duration.toFixed(3)),
    analysisSampleRate: Math.round(analysisSampleRate),
    bpm: tempo.bpm,
    bpmConfidence: Number(tempo.confidence.toFixed(3)),
    beatPeriod: Number((60 / Math.max(tempo.bpm, 1)).toFixed(4)),
    beats: refinedBeats.map((time) => Number(time.toFixed(3))),
    beatStrengths: beatStrengths.map((value) => Number(value.toFixed(3))),
    onsets,
    accents,
    events,
    energy,
    frequency,
    onsetCurve: downsampleCurve(envelope.values, 1600),
    onsetCurveDuration: Number((frames.frameCount * frames.hopSeconds).toFixed(3)),
    meta: {
      frameCount: frames.frameCount,
      hopSeconds: Number(frames.hopSeconds.toFixed(5)),
      bandCount: BAND_EDGES.length,
      warnings,
    },
  };
}
