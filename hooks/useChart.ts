"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisResult } from "@/lib/analysis/types";
import { generateChart } from "@/lib/chart/generate";
import { computeChartStats } from "@/lib/chart/stats";
import {
  addEvent,
  deleteEvent,
  nudgeEvent,
  setEventLane,
  type ChartEditResult,
} from "@/lib/chart/edit";
import { DEFAULT_SETTINGS, settingsForDifficulty } from "@/lib/chart/settings";
import type {
  Chart,
  ChartDifficulty,
  ChartEvent,
  ChartSettings,
  ChartStats,
  Lane,
} from "@/lib/chart/types";
import type { TrackInfo } from "./useWorkspace";

export interface ChartWorkspace {
  settings: ChartSettings;
  chart: Chart | null;
  stats: ChartStats | null;
  selectedId: string | null;
  selectedEvent: ChartEvent | null;
  /** true when the controls no longer match the generated chart */
  settingsDirty: boolean;
  message: string | null;
  canUndo: boolean;
  updateSettings: (patch: Partial<ChartSettings>) => void;
  setDifficulty: (difficulty: ChartDifficulty) => void;
  resetSettings: () => void;
  generate: () => void;
  regenerate: () => void;
  /** Build a chart for a difficulty without touching the current chart state. */
  buildChart: (difficulty: ChartDifficulty) => Chart | null;
  select: (id: string | null) => void;
  addAt: (time: number) => void;
  removeSelected: () => void;
  changeLane: (lane: Lane) => void;
  nudgeSelected: (deltaSeconds: number) => void;
  undo: () => void;
}

const HISTORY_LIMIT = 40;

export function useChart(track: TrackInfo | null, analysis: AnalysisResult | null): ChartWorkspace {
  const [settings, setSettings] = useState<ChartSettings>(DEFAULT_SETTINGS);
  const [chart, setChart] = useState<Chart | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [historyCount, setHistoryCount] = useState(0);
  const historyRef = useRef<Chart[]>([]);

  // A chart is tied to one analysis pass; a new track or a re-analysis
  // invalidates it rather than silently drawing stale tiles.
  useEffect(() => {
    setChart(null);
    setSelectedId(null);
    setMessage(null);
    historyRef.current = [];
    setHistoryCount(0);
  }, [analysis]);

  const generateWith = useCallback(
    (nextSettings: ChartSettings) => {
      if (!analysis || !track) {
        setMessage("Load a track and run Analyze before generating a chart.");
        return;
      }
      try {
        const built = generateChart({
          analysis,
          song: { name: track.name, duration: track.duration },
          settings: nextSettings,
        });
        setChart(built);
        setSelectedId(null);
        setMessage(
          built.events.length === 0
            ? "No musical events cleared the current settings. Lower the threshold or raise density."
            : null,
        );
        historyRef.current = [];
        setHistoryCount(0);
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : "Chart generation failed.");
      }
    },
    [analysis, track],
  );

  const generate = useCallback(() => generateWith(settings), [generateWith, settings]);

  const buildChart = useCallback(
    (difficulty: ChartDifficulty): Chart | null => {
      if (!analysis || !track) return null;
      try {
        return generateChart({
          analysis,
          song: { name: track.name, duration: track.duration },
          settings: settingsForDifficulty(difficulty, settings.seed),
        });
      } catch {
        return null;
      }
    },
    [analysis, track, settings.seed],
  );

  const regenerate = useCallback(() => {
    const next: ChartSettings = {
      ...settings,
      seed: (settings.seed + 1) % 100000,
    };
    setSettings(next);
    generateWith(next);
  }, [generateWith, settings]);

  const updateSettings = useCallback((patch: Partial<ChartSettings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  const setDifficulty = useCallback((difficulty: ChartDifficulty) => {
    setSettings((current) => settingsForDifficulty(difficulty, current.seed));
  }, []);

  const resetSettings = useCallback(() => {
    setSettings((current) => settingsForDifficulty(current.difficulty, current.seed));
  }, []);

  const applyEdit = useCallback((result: ChartEditResult) => {
    if (result.error) {
      setMessage(result.error);
      return;
    }
    setChart((current) => {
      if (current) {
        historyRef.current.push(current);
        if (historyRef.current.length > HISTORY_LIMIT) historyRef.current.shift();
      }
      return result.chart;
    });
    setHistoryCount(historyRef.current.length);
    if (result.eventId) setSelectedId(result.eventId);
    setMessage(null);
  }, []);

  const select = useCallback((id: string | null) => {
    setSelectedId(id);
  }, []);

  const addAt = useCallback(
    (time: number) => {
      if (!chart) {
        setMessage("Generate a chart first, then add tiles to it.");
        return;
      }
      applyEdit(addEvent(chart, time));
    },
    [applyEdit, chart],
  );

  const removeSelected = useCallback(() => {
    if (!chart || !selectedId) {
      setMessage("Select a tile on the timeline first.");
      return;
    }
    const result = deleteEvent(chart, selectedId);
    if (!result.error) setSelectedId(null);
    applyEdit(result);
  }, [applyEdit, chart, selectedId]);

  const changeLane = useCallback(
    (lane: Lane) => {
      if (!chart || !selectedId) return;
      applyEdit(setEventLane(chart, selectedId, lane));
    },
    [applyEdit, chart, selectedId],
  );

  const nudgeSelected = useCallback(
    (deltaSeconds: number) => {
      if (!chart || !selectedId) return;
      applyEdit(nudgeEvent(chart, selectedId, deltaSeconds));
    },
    [applyEdit, chart, selectedId],
  );

  const undo = useCallback(() => {
    const previous = historyRef.current.pop();
    setHistoryCount(historyRef.current.length);
    if (!previous) {
      setMessage("Nothing to undo.");
      return;
    }
    setChart(previous);
    setSelectedId(null);
    setMessage("Reverted the last edit.");
  }, []);

  const stats = useMemo(() => (chart ? computeChartStats(chart) : null), [chart]);
  const selectedEvent = useMemo(
    () => chart?.events.find((event) => event.id === selectedId) ?? null,
    [chart, selectedId],
  );
  const settingsDirty = useMemo(() => {
    if (!chart) return false;
    return JSON.stringify(chart.settings) !== JSON.stringify(settings);
  }, [chart, settings]);

  return {
    settings,
    chart,
    stats,
    selectedId,
    selectedEvent,
    settingsDirty,
    message,
    canUndo: historyCount > 0,
    updateSettings,
    setDifficulty,
    resetSettings,
    generate,
    regenerate,
    buildChart,
    select,
    addAt,
    removeSelected,
    changeLane,
    nudgeSelected,
    undo,
  };
}
