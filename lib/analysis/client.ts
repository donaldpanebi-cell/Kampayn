import type {
  AnalysisProgress,
  AnalysisResult,
  WaveformPeaks,
} from "./types";

/**
 * Typed, promise-based facade over the analysis worker.
 * Instantiated only in the browser (from a client component).
 */
export class AnalysisWorkerClient {
  private worker: Worker;
  private sequence = 0;
  private pending = new Map<
    number,
    {
      resolve: (value: never) => void;
      reject: (error: Error) => void;
      onProgress?: (update: AnalysisProgress) => void;
    }
  >();

  constructor() {
    this.worker = new Worker(new URL("../../workers/analysis.worker.ts", import.meta.url));
    this.worker.addEventListener("message", this.handleMessage);
    this.worker.addEventListener("error", this.handleWorkerError);
  }

  private handleWorkerError = (event: ErrorEvent) => {
    const error = new Error(event.message || "The analysis worker crashed.");
    for (const [, entry] of this.pending) entry.reject(error);
    this.pending.clear();
  };

  private handleMessage = (event: MessageEvent) => {
    const message = event.data as
      | { type: "loaded"; requestId: number; peaks: WaveformPeaks }
      | { type: "progress"; requestId: number; progress: number; stage: AnalysisProgress["stage"]; label: string }
      | { type: "analyzed"; requestId: number; result: AnalysisResult }
      | { type: "reset"; requestId: number }
      | { type: "error"; requestId: number; message: string };

    const entry = this.pending.get(message.requestId);
    if (!entry) return;

    if (message.type === "progress") {
      entry.onProgress?.({
        progress: message.progress,
        stage: message.stage,
        label: message.label,
      });
      return;
    }

    this.pending.delete(message.requestId);

    if (message.type === "error") {
      entry.reject(new Error(message.message));
    } else if (message.type === "loaded") {
      (entry.resolve as unknown as (value: WaveformPeaks) => void)(message.peaks);
    } else if (message.type === "analyzed") {
      (entry.resolve as unknown as (value: AnalysisResult) => void)(message.result);
    } else if (message.type === "reset") {
      (entry.resolve as unknown as (value: null) => void)(null);
    }
  };

  load(
    samples: Float32Array,
    sampleRate: number,
    duration: number,
  ): Promise<WaveformPeaks> {
    const requestId = ++this.sequence;
    return new Promise<WaveformPeaks>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as unknown as (value: never) => void,
        reject,
      });
      const transferable = samples.buffer as ArrayBuffer;
      this.worker.postMessage(
        { type: "load", requestId, samples, sampleRate, duration },
        [transferable],
      );
    });
  }

  analyze(onProgress?: (update: AnalysisProgress) => void): Promise<AnalysisResult> {
    const requestId = ++this.sequence;
    return new Promise<AnalysisResult>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as unknown as (value: never) => void,
        reject,
        onProgress,
      });
      this.worker.postMessage({ type: "analyze", requestId });
    });
  }

  reset(): Promise<void> {
    const requestId = ++this.sequence;
    return new Promise<void>((resolve, reject) => {
      this.pending.set(requestId, {
        resolve: resolve as unknown as (value: never) => void,
        reject,
      });
      this.worker.postMessage({ type: "reset", requestId });
    });
  }

  terminate() {
    this.worker.removeEventListener("message", this.handleMessage);
    this.worker.removeEventListener("error", this.handleWorkerError);
    this.pending.clear();
    this.worker.terminate();
  }
}
