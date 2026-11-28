/**
 * Shared types for the Chart Lab analysis pipeline.
 *
 * Everything here must stay free of browser-only APIs so the pipeline can be
 * executed in a Web Worker *and* in Node for headless tests.
 */

export type AnalysisStage =
  | "idle"
  | "decoding"
  | "spectral"
  | "onsets"
  | "tempo"
  | "beats"
  | "accents"
  | "done"
  | "error";

export interface AnalysisProgress {
  stage: AnalysisStage;
  /** 0..1 */
  progress: number;
  label: string;
}

/** A detected transient (sound attack) with band information. */
export interface Onset {
  /** seconds */
  time: number;
  /** 0..1 relative transient strength */
  strength: number;
  /** 0..1 low band (20–150 Hz) energy ratio of the attack */
  low: number;
  /** 0..1 mid band (500–2000 Hz) energy ratio of the attack */
  mid: number;
  /** 0..1 high band (2–11 kHz) energy ratio of the attack */
  high: number;
}

export type AccentKind = "kick" | "snare" | "hat" | "tonal" | "accent";

/** A musical accent: an onset weighted by beat alignment, band content and energy. */
export interface Accent {
  time: number;
  /** 0..1 combined salience score */
  score: number;
  kind: AccentKind;
  /** distance in seconds to the nearest tracked beat */
  beatOffset: number;
}

/** A potential gameplay event: deduplicated, high-salience accents. */
export interface BeatEventCandidate {
  time: number;
  score: number;
  kind: AccentKind;
  /** true when the event sits close to the tracked pulse */
  onBeat: boolean;
}

export interface EnergySection {
  start: number;
  end: number;
  /** mean RMS in dBFS */
  loudnessDb: number;
  label: "quiet" | "medium" | "loud";
}

export interface EnergyAnalysis {
  /** normalised 0..1 short-term energy curve for display */
  curve: number[];
  /** time span covered by `curve` (seconds) */
  curveDuration: number;
  averageDb: number;
  peakDb: number;
  dynamicRangeDb: number;
  sections: EnergySection[];
}

export interface FrequencyAnalysis {
  /** normalised band curves for display, each 0..1 */
  low: number[];
  lowMid: number[];
  mid: number[];
  highMid: number[];
  high: number[];
  curveDuration: number;
  /** share of total spectral energy per band, 0..1, sums to ~1 */
  share: {
    low: number;
    lowMid: number;
    mid: number;
    highMid: number;
    high: number;
  };
  /** band that carries the most energy over the whole track */
  dominantBand: BandName;
}

export type BandName = "low" | "lowMid" | "mid" | "highMid" | "high";

export interface WaveformPeaks {
  /** number of original samples summarised by each bucket */
  bucketSamples: number;
  /** per-bucket minimum sample value, -1..1 */
  min: Float32Array;
  /** per-bucket maximum sample value, -1..1 */
  max: Float32Array;
  /** original sample rate of the peak source */
  sampleRate: number;
  /** total samples summarised */
  sampleCount: number;
}

export interface AnalysisResult {
  analyzerVersion: string;
  /** duration of the analysed audio in seconds */
  duration: number;
  /** sample rate used internally for feature extraction */
  analysisSampleRate: number;
  bpm: number;
  /** 0..1 confidence of the tempo estimate */
  bpmConfidence: number;
  /** seconds between tracked beats at the estimated tempo */
  beatPeriod: number;
  /** tracked beat positions (seconds), may drift slightly with the music */
  beats: number[];
  /** 0..1 relative strength of each tracked beat */
  beatStrengths: number[];
  onsets: Onset[];
  accents: Accent[];
  events: BeatEventCandidate[];
  energy: EnergyAnalysis;
  frequency: FrequencyAnalysis;
  /** downsampled onset/transient strength curve for the timeline overlay */
  onsetCurve: number[];
  onsetCurveDuration: number;
  meta: {
    frameCount: number;
    hopSeconds: number;
    bandCount: number;
    warnings: string[];
  };
}

export interface AnalysisRequest {
  samples: Float32Array;
  sampleRate: number;
  duration: number;
}
