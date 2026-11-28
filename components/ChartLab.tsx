"use client";

import { useCallback, useEffect, useState } from "react";
import { AnalysisPanel } from "./AnalysisPanel";
import { BrandHeader } from "./BrandHeader";
import { ChartControls } from "./ChartControls";
import { ChartPanel } from "./ChartPanel";
import { DEFAULT_LAYERS, LayerToggles, type LayerState } from "./LayerToggles";
import { TrackStrip } from "./TrackStrip";
import { TransportBar } from "./TransportBar";
import { UploadPanel } from "./UploadPanel";
import { WaveformTimeline } from "./WaveformTimeline";
import { useChart } from "@/hooks/useChart";
import { useTransport } from "@/hooks/useTransport";
import { useWorkspace } from "@/hooks/useWorkspace";

export function ChartLab() {
  const workspace = useWorkspace();
  const chartWorkspace = useChart(workspace.track, workspace.analysis.result);
  const [layers, setLayers] = useState<LayerState>(DEFAULT_LAYERS);
  const [transportState, transportControls] = useTransport(workspace.track?.url ?? null);

  const handleLoad = useCallback(
    (file: File) => {
      void workspace.loadFile(file);
    },
    [workspace],
  );

  // Keyboard transport shortcuts (ignored while typing in a control).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        transportControls.toggle();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        transportControls.seekBy(event.shiftKey ? -5 : -1);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        transportControls.seekBy(event.shiftKey ? 5 : 1);
      } else if (event.key === "Home") {
        event.preventDefault();
        transportControls.seek(0);
      } else if (
        (event.key === "Delete" || event.key === "Backspace") &&
        chartWorkspace.selectedId
      ) {
        event.preventDefault();
        chartWorkspace.removeSelected();
      } else if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "z") {
        event.preventDefault();
        chartWorkspace.undo();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [transportControls, chartWorkspace]);

  return (
    <div className="app-shell">
      <BrandHeader />

      <main className="workspace">
        {!workspace.track || !workspace.peaks ? (
          <UploadPanel
            onFile={handleLoad}
            onSample={() => void workspace.loadSample()}
            loading={workspace.loading}
            error={workspace.error}
          />
        ) : (
          <>
            <TrackStrip track={workspace.track} onRemove={workspace.removeTrack} />

            <TransportBar
              playing={transportState.playing}
              ready={transportState.ready}
              currentTime={transportState.currentTime}
              duration={transportState.duration || workspace.track.duration}
              volume={transportState.volume}
              muted={transportState.muted}
              analysis={workspace.analysis}
              hasTrack={Boolean(workspace.track)}
              onToggle={transportControls.toggle}
              onRestart={transportControls.restart}
              onSeek={transportControls.seek}
              onVolume={transportControls.setVolume}
              onMute={transportControls.toggleMute}
              onAnalyze={() => void workspace.runAnalysis()}
            />

            {transportState.error ? (
              <div className="notice notice-error" role="alert">
                <strong>Playback problem.</strong>
                <span>{transportState.error}</span>
              </div>
            ) : null}

            <div className="control-strip">
              <LayerToggles
                layers={layers}
                onChange={setLayers}
                analysis={workspace.analysis.result}
                chartEventCount={chartWorkspace.chart?.events.length}
              />
            </div>

            <WaveformTimeline
              peaks={workspace.peaks}
              duration={workspace.track.duration}
              currentTime={transportState.currentTime}
              playing={transportState.playing}
              analysis={workspace.analysis.result}
              layers={layers}
              chart={chartWorkspace.chart}
              selectedEventId={chartWorkspace.selectedId}
              onSelectEvent={chartWorkspace.select}
              onSeek={transportControls.seek}
            />

            <ChartControls
              settings={chartWorkspace.settings}
              analysisReady={workspace.analysis.status === "ready"}
              hasChart={Boolean(chartWorkspace.chart)}
              settingsDirty={chartWorkspace.settingsDirty}
              onSettings={chartWorkspace.updateSettings}
              onDifficulty={chartWorkspace.setDifficulty}
              onGenerate={chartWorkspace.generate}
              onRegenerate={chartWorkspace.regenerate}
              onReset={chartWorkspace.resetSettings}
            />

            <ChartPanel
              chartWorkspace={chartWorkspace}
              currentTime={transportState.currentTime}
              onSeek={transportControls.seek}
            />

            <AnalysisPanel analysis={workspace.analysis} duration={workspace.track.duration} />
          </>
        )}
      </main>

      <footer className="app-footer">
        <span>PANUGO CHART LAB · Phase 2</span>
        <span>Decoding, analysis and chart generation stay in this browser tab — no uploads, no accounts.</span>
      </footer>
    </div>
  );
}
