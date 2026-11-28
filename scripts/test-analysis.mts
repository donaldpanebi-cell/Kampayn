/**
 * Headless validation of the analysis pipeline.
 *
 * Synthesises deterministic test tracks with a known tempo and known event
 * positions, runs the real pipeline (the same module the Web Worker uses) and
 * asserts that the measured values match the ground truth.
 *
 * Run with: npm run test:analysis
 */
import { runAnalysis } from "../lib/analysis";
import { FFT } from "../lib/analysis/fft";
import { buildWaveformPeaks } from "../lib/analysis/waveform";
import { writeFileSync, mkdirSync } from "node:fs";

const SAMPLE_RATE = 44100;

interface SynthOptions {
  bpm: number;
  seconds: number;
  /** add off-beat 16th hats so onsets exist away from the pulse */
  offbeatHats?: boolean;
  /** silence after this many seconds (tests section detection) */
  fadeAfter?: number;
}

/** Simple deterministic PRNG so tests never flake. */
function makeRandom(seed = 12345) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

function synthesise({ bpm, seconds, offbeatHats = false, fadeAfter }: SynthOptions): Float32Array {
  const length = Math.floor(seconds * SAMPLE_RATE);
  const output = new Float32Array(length);
  const random = makeRandom();
  const beat = 60 / bpm;
  const beats = Math.floor(seconds / beat);

  const addKick = (at: number) => {
    const start = Math.floor(at * SAMPLE_RATE);
    for (let i = 0; i < 2600; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 26);
      const frequency = 118 * Math.exp(-t * 22) + 44;
      output[index] += 0.85 * envelope * Math.sin(2 * Math.PI * frequency * t);
    }
  };

  const addSnare = (at: number) => {
    const start = Math.floor(at * SAMPLE_RATE);
    for (let i = 0; i < 2200; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 30);
      const noise = random() * 2 - 1;
      output[index] += 0.45 * envelope * (noise * 0.75 + Math.sin(2 * Math.PI * 190 * t) * 0.5);
    }
  };

  const addHat = (at: number) => {
    const start = Math.floor(at * SAMPLE_RATE);
    let previous = 0;
    for (let i = 0; i < 700; i++) {
      const index = start + i;
      if (index >= length) break;
      const t = i / SAMPLE_RATE;
      const envelope = Math.exp(-t * 90);
      const noise = random() * 2 - 1;
      const highpassed = noise - previous * 0.9;
      previous = noise;
      output[index] += 0.22 * envelope * highpassed;
    }
  };

  // A soft pad so the low band is not silent between kicks.
  for (let i = 0; i < length; i++) {
    const t = i / SAMPLE_RATE;
    output[i] += 0.05 * Math.sin(2 * Math.PI * 110 * t) + 0.03 * Math.sin(2 * Math.PI * 220 * t);
  }

  for (let b = 0; b < beats; b++) {
    const time = b * beat;
    addKick(time);
    if (b % 4 === 2) addSnare(time);
    addHat(time + beat / 2);
    if (offbeatHats) {
      addHat(time + beat / 4);
      addHat(time + (beat * 3) / 4);
    }
  }

  if (fadeAfter !== undefined) {
    const fadeStart = Math.floor(fadeAfter * SAMPLE_RATE);
    for (let i = fadeStart; i < length; i++) output[i] *= 0.03;
  }

  // Normalise to a comfortable level.
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(output[i]));
  if (peak > 0) {
    for (let i = 0; i < length; i++) output[i] = (output[i] / peak) * 0.9;
  }
  return output;
}

function writeWav(path: string, samples: Float32Array, sampleRate: number) {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const writeString = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(36, "data");
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, clamped * 0x7fff, true);
  }
  writeFileSync(path, Buffer.from(bytes));
}

let failures = 0;
let checks = 0;

function check(label: string, condition: boolean, detail: string) {
  checks++;
  if (condition) {
    console.log(`  PASS  ${label} — ${detail}`);
  } else {
    failures++;
    console.log(`  FAIL  ${label} — ${detail}`);
  }
}

function testFft() {
  console.log("\nFFT correctness");
  const size = 64;
  const fft = new FFT(size);
  const input = new Float32Array(size);
  for (let i = 0; i < size; i++) input[i] = Math.sin((2 * Math.PI * 5 * i) / size) + 0.5;
  const out = new Float32Array(size / 2);
  fft.magnitude(input, out);

  // Naive DFT for comparison.
  let maxError = 0;
  for (let k = 0; k < size / 2; k++) {
    let real = 0;
    let imag = 0;
    for (let n = 0; n < size; n++) {
      const angle = (-2 * Math.PI * k * n) / size;
      real += input[n] * Math.cos(angle);
      imag += input[n] * Math.sin(angle);
    }
    maxError = Math.max(maxError, Math.abs(Math.hypot(real, imag) - out[k]));
  }
  check("FFT matches naive DFT", maxError < 1e-3, `max bin error ${maxError.toExponential(2)}`);

  let peakBin = 1;
  for (let k = 1; k < size / 2; k++) if (out[k] > out[peakBin]) peakBin = k;
  check("FFT finds the 5 Hz-test tone bin", peakBin === 5, `peak bin ${peakBin} (expected 5)`);
}

function testTempo(bpm: number, seconds: number, label: string) {
  console.log(`\nPipeline: synthetic ${label} (${bpm} BPM, ${seconds}s)`);
  const samples = synthesise({ bpm, seconds });

  const started = Date.now();
  const result = runAnalysis({ samples, sampleRate: SAMPLE_RATE, duration: seconds });
  const elapsed = Date.now() - started;

  const expectedBeats = Math.floor(seconds / (60 / bpm));
  const bpmError = Math.abs(result.bpm - bpm);
  check("tempo within ±3 BPM", bpmError <= 3, `measured ${result.bpm} BPM (error ${bpmError.toFixed(2)})`);
  check(
    "beat count close to ground truth",
    Math.abs(result.beats.length - expectedBeats) <= Math.max(3, expectedBeats * 0.15),
    `${result.beats.length} beats (expected ~${expectedBeats})`,
  );
  check("onsets detected", result.onsets.length > expectedBeats * 0.8, `${result.onsets.length} onsets`);
  check("accents scored", result.accents.length > 0, `${result.accents.length} accents`);
  check("gameplay candidates selected", result.events.length > 0, `${result.events.length} candidates`);
  check(
    "beats near the true grid",
    medianBeatError(result.beats, 60 / bpm) < 0.06,
    `median offset ${medianBeatError(result.beats, 60 / bpm).toFixed(3)}s`,
  );
  check("energy sections found", result.energy.sections.length >= 1, `${result.energy.sections.length} sections`);
  check(
    "frequency shares sum to 1",
    Math.abs(Object.values(result.frequency.share).reduce((a, b) => a + b, 0) - 1) < 0.02,
    JSON.stringify(result.frequency.share),
  );
  check("runs quickly", elapsed < 8000, `${elapsed} ms for ${seconds}s of audio`);
  check(
    "not a naive regular grid",
    result.accents.some((accent) => accent.beatOffset > 0.02),
    "at least one accent is intentionally off-grid",
  );

  return result;
}

function medianBeatError(beats: number[], period: number): number {
  if (beats.length === 0) return Number.POSITIVE_INFINITY;
  const errors: number[] = [];
  for (const beat of beats) {
    const phase = beat % period;
    errors.push(Math.min(phase, period - phase));
  }
  errors.sort((a, b) => a - b);
  return errors[Math.floor(errors.length / 2)];
}

function testOffbeatOnsets() {
  console.log("\nPipeline: 100 BPM with off-beat 16th hats");
  const samples = synthesise({ bpm: 100, seconds: 12, offbeatHats: true });
  const result = runAnalysis({ samples, sampleRate: SAMPLE_RATE, duration: 12 });

  const expectedBeats = Math.floor(12 / 0.6);
  check("tempo within ±3 BPM", Math.abs(result.bpm - 100) <= 3, `measured ${result.bpm} BPM`);
  check(
    "onsets exceed beat count (syncopation detected)",
    result.onsets.length > expectedBeats * 1.2,
    `${result.onsets.length} onsets vs ${expectedBeats} beats`,
  );
  const offBeatOnsets = result.onsets.filter((onset) => {
    const phase = onset.time % 0.6;
    return Math.min(phase, 0.6 - phase) > 0.08;
  });
  check("off-beat onsets exist", offBeatOnsets.length > 5, `${offBeatOnsets.length} off-beat onsets`);
}

function testSilenceRejected() {
  console.log("\nGuard rails");
  const silence = new Float32Array(SAMPLE_RATE * 3);
  let error = "";
  try {
    runAnalysis({ samples: silence, sampleRate: SAMPLE_RATE, duration: 3 });
  } catch (cause) {
    error = cause instanceof Error ? cause.message : String(cause);
  }
  check("silent audio is rejected, not invented", /silent/i.test(error), error || "no error thrown");

  let shortError = "";
  try {
    runAnalysis({ samples: new Float32Array(1000), sampleRate: SAMPLE_RATE, duration: 1000 / SAMPLE_RATE });
  } catch (cause) {
    shortError = cause instanceof Error ? cause.message : String(cause);
  }
  check("too-short audio is rejected", /too short/i.test(shortError), shortError || "no error thrown");
}

function testWaveformPeaks() {
  console.log("\nWaveform peaks");
  const samples = synthesise({ bpm: 120, seconds: 4 });
  const peaks = buildWaveformPeaks(samples, SAMPLE_RATE, 128);
  check("bucket count matches signal", peaks.max.length === Math.ceil(samples.length / 128), `${peaks.max.length} buckets`);
  let invalid = 0;
  for (let i = 0; i < peaks.max.length; i++) {
    if (peaks.max[i] < peaks.min[i] || peaks.max[i] > 1.0001 || peaks.min[i] < -1.0001) invalid++;
  }
  check("min/max ranges are valid", invalid === 0, `${invalid} invalid buckets`);
}

// --- run ---
mkdirSync("public/sample", { recursive: true });
const demo = synthesise({ bpm: 120, seconds: 16, offbeatHats: true, fadeAfter: 12 });
writeWav("public/sample/panugo-sample-120bpm.wav", demo, SAMPLE_RATE);
console.log("Wrote public/sample/panugo-sample-120bpm.wav");

testFft();
const main = testTempo(120, 20, "four-to-the-floor loop");
testTempo(90, 18, "slow groove");
testOffbeatOnsets();
testSilenceRejected();
testWaveformPeaks();

console.log(`\n${checks - failures}/${checks} checks passed`);
if (failures > 0) {
  console.error(`${failures} check(s) failed`);
  process.exit(1);
}

// Keep a small JSON fixture of the main result for inspection.
writeFileSync(
  "public/sample/analysis-fixture.json",
  JSON.stringify(
    {
      bpm: main.bpm,
      bpmConfidence: main.bpmConfidence,
      beats: main.beats.length,
      onsets: main.onsets.length,
      accents: main.accents.length,
      events: main.events.length,
      sections: main.energy.sections.length,
      share: main.frequency.share,
    },
    null,
    2,
  ),
);
console.log("Wrote public/sample/analysis-fixture.json");
