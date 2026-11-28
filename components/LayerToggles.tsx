"use client";

import type { AnalysisResult } from "@/lib/analysis/types";

export interface LayerState {
  beats: boolean;
  onsets: boolean;
  accents: boolean;
  events: boolean;
  energy: boolean;
  sections: boolean;
  chart: boolean;
}

export const DEFAULT_LAYERS: LayerState = {
  beats: true,
  onsets: true,
  accents: true,
  events: true,
  energy: true,
  sections: true,
  chart: true,
};

interface LayerTogglesProps {
  layers: LayerState;
  onChange: (layers: LayerState) => void;
  analysis: AnalysisResult | null;
  chartEventCount?: number;
}

export function LayerToggles({ layers, onChange, analysis, chartEventCount }: LayerTogglesProps) {
  const toggle = (key: keyof LayerState) => onChange({ ...layers, [key]: !layers[key] });
  const analysisDisabled = !analysis;
  const chartDisabled = chartEventCount === undefined;

  const items: Array<{
    key: keyof LayerState;
    label: string;
    className: string;
    count?: number;
    disabled: boolean;
    title?: string;
  }> = [
    { key: "beats", label: "Beats", className: "swatch-beat", count: analysis?.beats.length, disabled: analysisDisabled, title: "Run Analyze to populate this layer" },
    { key: "onsets", label: "Onsets", className: "swatch-onset", count: analysis?.onsets.length, disabled: analysisDisabled, title: "Run Analyze to populate this layer" },
    { key: "accents", label: "Accents", className: "swatch-accent", count: analysis?.accents.length, disabled: analysisDisabled, title: "Run Analyze to populate this layer" },
    { key: "events", label: "Candidates", className: "swatch-event", count: analysis?.events.length, disabled: analysisDisabled, title: "Run Analyze to populate this layer" },
    { key: "energy", label: "Energy", className: "swatch-energy", disabled: false },
    { key: "sections", label: "Sections", className: "swatch-section", disabled: false },
    { key: "chart", label: "Chart", className: "swatch-chart", count: chartEventCount, disabled: chartDisabled, title: "Generate a chart to populate this layer" },
  ];

  return (
    <div className="layers" role="group" aria-label="Timeline layers">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          className={`layer-toggle${layers[item.key] ? " is-on" : ""}${item.key === "chart" ? " layer-chart" : ""}`}
          onClick={() => toggle(item.key)}
          disabled={item.disabled}
          aria-pressed={layers[item.key]}
          title={item.disabled ? item.title : undefined}
        >
          <span className={`swatch ${item.className}`} aria-hidden="true" />
          <span>{item.label}</span>
          {typeof item.count === "number" ? <span className="layer-count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
