"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AnalysisWorkerClient } from "@/lib/analysis/client";
import { decodeAudioFile, fileExtension } from "@/lib/audio/decode";
import type { AnalysisResult, WaveformPeaks } from "@/lib/analysis/types";

export interface TrackInfo {
  name: string;
  size: number;
  format: string;
  sampleRate: number;
  channels: number;
  duration: number;
  url: string;
}

export interface AnalysisState {
  status: "idle" | "running" | "ready" | "error";
  /** 0..1 */
  progress: number;
  label: string;
  result: AnalysisResult | null;
  error: string | null;
}

export interface Workspace {
  track: TrackInfo | null;
  peaks: WaveformPeaks | null;
  loading: boolean;
  error: string | null;
  analysis: AnalysisState;
  loadFile: (file: File) => Promise<void>;
  loadSample: () => Promise<void>;
  removeTrack: () => void;
  runAnalysis: () => Promise<void>;
  clearError: () => void;
}

const IDLE_ANALYSIS: AnalysisState = {
  status: "idle",
  progress: 0,
  label: "",
  result: null,
  error: null,
};

export const SAMPLE_TRACK_URL = "/sample/panugo-sample-120bpm.wav";

export function useWorkspace(): Workspace {
  const [track, setTrack] = useState<TrackInfo | null>(null);
  const [peaks, setPeaks] = useState<WaveformPeaks | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisState>(IDLE_ANALYSIS);

  const clientRef = useRef<AnalysisWorkerClient | null>(null);
  const urlRef = useRef<string | null>(null);
  const loadTokenRef = useRef(0);
  // Guards against a result from a previous track arriving after the user has
  // already removed that track or loaded a different one.
  const analysisTokenRef = useRef(0);

  const getClient = useCallback(() => {
    if (!clientRef.current) clientRef.current = new AnalysisWorkerClient();
    return clientRef.current;
  }, []);

  useEffect(() => {
    return () => {
      clientRef.current?.terminate();
      clientRef.current = null;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    };
  }, []);

  const ingest = useCallback(
    async (file: File) => {
      const token = ++loadTokenRef.current;
      analysisTokenRef.current++;
      setLoading(true);
      setError(null);
      setAnalysis(IDLE_ANALYSIS);

      try {
        const decoded = await decodeAudioFile(file);
        if (token !== loadTokenRef.current) return;

        const client = getClient();
        const result = await client.load(decoded.mono, decoded.sampleRate, decoded.duration);
        if (token !== loadTokenRef.current) return;

        if (urlRef.current) URL.revokeObjectURL(urlRef.current);
        const url = URL.createObjectURL(file);
        urlRef.current = url;

        setPeaks(result);
        setTrack({
          name: file.name,
          size: decoded.bytes,
          format: fileExtension(file.name).toUpperCase() || "AUDIO",
          sampleRate: decoded.sampleRate,
          channels: decoded.channels,
          duration: decoded.duration,
          url,
        });
      } catch (cause) {
        if (token !== loadTokenRef.current) return;
        setError(cause instanceof Error ? cause.message : "Could not load that audio file.");
        setTrack(null);
        setPeaks(null);
      } finally {
        if (token === loadTokenRef.current) setLoading(false);
      }
    },
    [getClient],
  );

  const loadFile = useCallback(async (file: File) => ingest(file), [ingest]);

  const loadSample = useCallback(async () => {
    try {
      setError(null);
      const response = await fetch(SAMPLE_TRACK_URL);
      if (!response.ok) throw new Error("The bundled sample track is missing.");
      const blob = await response.blob();
      const file = new File([blob], "panugo-sample-120bpm.wav", { type: "audio/wav" });
      await ingest(file);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load the sample track.");
    }
  }, [ingest]);

  const removeTrack = useCallback(() => {
    loadTokenRef.current++;
    analysisTokenRef.current++;
    void clientRef.current?.reset().catch(() => undefined);
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setTrack(null);
    setPeaks(null);
    setAnalysis(IDLE_ANALYSIS);
    setError(null);
    setLoading(false);
  }, []);

  const runAnalysis = useCallback(async () => {
    if (!track) return;
    const token = ++analysisTokenRef.current;
    const client = getClient();
    setAnalysis({ status: "running", progress: 0, label: "Analysing audio", result: null, error: null });
    try {
      const result = await client.analyze((update) => {
        if (token !== analysisTokenRef.current) return;
        setAnalysis({
          status: "running",
          progress: update.progress,
          label: update.label,
          result: null,
          error: null,
        });
      });
      if (token !== analysisTokenRef.current) return;
      setAnalysis({ status: "ready", progress: 1, label: "Analysis complete", result, error: null });
    } catch (cause) {
      if (token !== analysisTokenRef.current) return;
      setAnalysis({
        status: "error",
        progress: 0,
        label: "",
        result: null,
        error: cause instanceof Error ? cause.message : "Analysis failed.",
      });
    }
  }, [getClient, track]);

  return {
    track,
    peaks,
    loading,
    error,
    analysis,
    loadFile,
    loadSample,
    removeTrack,
    runAnalysis,
    clearError: () => setError(null),
  };
}
