/// <reference lib="webworker" />

/**
 * Analysis Web Worker.
 *
 * Owns the decoded mono signal so the main thread never recomputes or copies
 * multi-megabyte buffers, builds waveform peaks on load, and runs the analysis
 * pipeline off the UI thread.
 */
import { runAnalysis } from "../lib/analysis";
import { buildWaveformPeaks } from "../lib/analysis/waveform";
import type { AnalysisRequest, AnalysisResult, WaveformPeaks } from "../lib/analysis/types";

type InboundMessage =
  | {
      type: "load";
      requestId: number;
      samples: Float32Array;
      sampleRate: number;
      duration: number;
    }
  | { type: "analyze"; requestId: number }
  | { type: "reset"; requestId: number };

type OutboundMessage =
  | { type: "loaded"; requestId: number; peaks: WaveformPeaks }
  | { type: "progress"; requestId: number; progress: number; stage: string; label: string }
  | { type: "analyzed"; requestId: number; result: AnalysisResult }
  | { type: "reset"; requestId: number }
  | { type: "error"; requestId: number; message: string; stage: "load" | "analyze" };

const scope = self as unknown as DedicatedWorkerGlobalScope;

let current: AnalysisRequest | null = null;

function post(message: OutboundMessage, transfer: Transferable[] = []) {
  scope.postMessage(message, transfer);
}

scope.addEventListener("message", (event: MessageEvent<InboundMessage>) => {
  const message = event.data;

  if (message.type === "load") {
    try {
      current = {
        samples: message.samples,
        sampleRate: message.sampleRate,
        duration: message.duration,
      };
      const peaks = buildWaveformPeaks(message.samples, message.sampleRate, 128);
      post({ type: "loaded", requestId: message.requestId, peaks }, [
        peaks.min.buffer,
        peaks.max.buffer,
      ]);
    } catch (error) {
      post({
        type: "error",
        requestId: message.requestId,
        message: error instanceof Error ? error.message : "Could not prepare the waveform.",
        stage: "load",
      });
    }
    return;
  }

  if (message.type === "reset") {
    current = null;
    post({ type: "reset", requestId: message.requestId });
    return;
  }

  if (message.type === "analyze") {
    if (!current) {
      post({
        type: "error",
        requestId: message.requestId,
        message: "No audio is loaded in the analysis worker.",
        stage: "analyze",
      });
      return;
    }
    try {
      const result = runAnalysis({
        samples: current.samples,
        sampleRate: current.sampleRate,
        duration: current.duration,
        onProgress: (update) =>
          post({
            type: "progress",
            requestId: message.requestId,
            progress: update.progress,
            stage: update.stage,
            label: update.label,
          }),
      });
      post({ type: "analyzed", requestId: message.requestId, result });
    } catch (error) {
      post({
        type: "error",
        requestId: message.requestId,
        message: error instanceof Error ? error.message : "Analysis failed.",
        stage: "analyze",
      });
    }
  }
});
