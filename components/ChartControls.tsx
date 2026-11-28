"use client";

import { useId } from "react";
import type { ChartDifficulty, ChartSettings } from "@/lib/chart/types";

interface ChartControlsProps {
  settings: ChartSettings;
  analysisReady: boolean;
  hasChart: boolean;
  settingsDirty: boolean;
  onSettings: (patch: Partial<ChartSettings>) => void;
  onDifficulty: (difficulty: ChartDifficulty) => void;
  onGenerate: () => void;
  onRegenerate: () => void;
  onReset: () => void;
}

const DIFFICULTY_COPY: Record<ChartDifficulty, string> = {
  easy: "Fewer tiles, main beats and clear accents, generous spacing.",
  hard: "Denser, syncopated detail, tighter spacing and more lane movement.",
};

export function ChartControls({
  settings,
  analysisReady,
  hasChart,
  settingsDirty,
  onSettings,
  onDifficulty,
  onGenerate,
  onRegenerate,
  onReset,
}: ChartControlsProps) {
  return (
    <section className="panel chart-controls" aria-label="Chart generator">
      <div className="chart-controls-head">
        <div>
          <h2>Chart generator</h2>
          <p className="muted">
            Builds four-lane tiles from the analysis above. Changing settings does not require
            re-analysing the song.
          </p>
        </div>
        {settingsDirty ? (
          <span className="pending-badge">Settings changed — generate to apply</span>
        ) : null}
      </div>

      <div className="difficulty-row" role="group" aria-label="Chart difficulty">
        {(["easy", "hard"] as ChartDifficulty[]).map((difficulty) => (
          <button
            key={difficulty}
            type="button"
            className={`difficulty-card${settings.difficulty === difficulty ? " is-active" : ""}`}
            aria-pressed={settings.difficulty === difficulty}
            onClick={() => onDifficulty(difficulty)}
          >
            <span className="difficulty-name">{difficulty === "easy" ? "Easy" : "Hard"}</span>
            <span className="difficulty-copy">{DIFFICULTY_COPY[difficulty]}</span>
          </button>
        ))}
      </div>

      <div className="slider-grid">
        <Slider
          label="Density"
          hint="Overall number of tiles the chart spends."
          value={settings.density}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(settings.density * 100)}%`}
          onChange={(value) => onSettings({ density: value })}
        />
        <Slider
          label="Minimum gap"
          hint="Closest allowed distance between two generated tiles."
          value={settings.minSpacing}
          min={0.06}
          max={0.6}
          step={0.01}
          display={`${Math.round(settings.minSpacing * 1000)} ms`}
          onChange={(value) => onSettings({ minSpacing: value })}
        />
        <Slider
          label="Accent sensitivity"
          hint="Higher keeps weaker detected accents; lower keeps only clear hits."
          value={settings.accentSensitivity}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(settings.accentSensitivity * 100)}%`}
          onChange={(value) => onSettings({ accentSensitivity: value })}
        />
        <Slider
          label="Off-beat detail"
          hint="How much music between the main beats becomes playable."
          value={settings.offbeatInclusion}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(settings.offbeatInclusion * 100)}%`}
          onChange={(value) => onSettings({ offbeatInclusion: value })}
        />
        <Slider
          label="Variation"
          hint="Breaks metronomic runs and varies lane patterns."
          value={settings.variation}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(settings.variation * 100)}%`}
          onChange={(value) => onSettings({ variation: value })}
        />
        <Slider
          label="Pulse focus"
          hint="Higher follows the main beat; lower follows secondary musical events."
          value={settings.beatPriority}
          min={0}
          max={1}
          step={0.01}
          display={`${Math.round(settings.beatPriority * 100)}%`}
          onChange={(value) => onSettings({ beatPriority: value })}
        />
      </div>

      <div className="chart-actions">
        <div className="chart-actions-main">
          <button
            type="button"
            className="button button-primary generate-button"
            onClick={onGenerate}
            disabled={!analysisReady}
            title={analysisReady ? undefined : "Run Analyze to enable chart generation"}
          >
            {hasChart ? "Regenerate chart" : "Generate chart"}
          </button>
          <button
            type="button"
            className="button"
            onClick={onRegenerate}
            disabled={!analysisReady}
            title="Regenerate with a new variation seed"
          >
            New variation
          </button>
          <button type="button" className="button button-ghost" onClick={onReset}>
            Reset settings
          </button>
        </div>
        <span className="muted chart-actions-note">
          {analysisReady
            ? `Seed ${settings.seed} · ${settings.difficulty === "easy" ? "Easy" : "Hard"}`
            : "Run Analyze on the loaded track first."}
        </span>
      </div>
    </section>
  );
}

interface SliderProps {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  display: string;
  onChange: (value: number) => void;
}

function Slider({ label, hint, value, min, max, step, display, onChange }: SliderProps) {
  const id = useId();
  return (
    <div className="chart-slider">
      <div className="chart-slider-head">
        <label htmlFor={id}>{label}</label>
        <span className="mono">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-describedby={`${id}-hint`}
      />
      <p className="chart-slider-hint" id={`${id}-hint`}>
        {hint}
      </p>
    </div>
  );
}
