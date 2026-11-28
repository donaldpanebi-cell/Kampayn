"use client";

import { useCallback, useEffect, useState } from "react";
import { AnalysisPanel } from "./AnalysisPanel";
import { BrandHeader } from "./BrandHeader";
import { ChartControls } from "./ChartControls";
import { ChartPanel } from "./ChartPanel";
import { GameplayPreview } from "./GameplayPreview";
import { DEFAULT_LAYERS, LayerToggles, type LayerState } from "./LayerToggles";
import { TrackStrip } from "./TrackStrip";
import { TransportBar } from "./TransportBar";
import { UploadPanel } from "./UploadPanel";
import { WaveformTimeline } from "./WaveformTimeline";
import { useChart } from "@/hooks/useChart";
import { useTransport } from "@/hooks/useTransport";
import { useWorkspace } from "@/hooks/useWorkspace";

type Mode = "editor" | "game";

export function ChartLab() {
  const workspace = useWorkspace();
  const chartWorkspace = useChart(workspace.track, workspace.analysis.result);
  const [layers, setLayers] = useState<LayerState>(DEFAULT_LAYERS);
  const [mode, setMode] = useState<Mode>("editor");
  // The studio playhead does not need per-frame React updates while the
  // gameplay preview owns the audio clock.
  const [transportState, transportControls] = useTransport(workspace.track?.url ?? null, {
    poll: mode === "editor",
  });

  const handleLoad = useCallback(
    (file: File) => {
      void workspace.loadFile(file);
    },
    [workspace],
  );

  const openGameplay = useCallback(() => {
    transportControls.pause();
    setMode("game");
  }, [transportControls]);

  const closeGameplay = useCallback(() => {
    transportControls.pause();
    transportControls.seek(0);
    setMode("editor");
  }, [transportControls]);

  // Keyboard transport shortcuts (ignored while typing in a control and while
  // the gameplay preview has its own key handling).
  useEffect(() => {
    if (mode !== "editor") return;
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
  }, [transportControls, chartWorkspace, mode]);

  const canPlay = Boolean(workspace.track && chartWorkspace.chart);

  if (mode === "game" && workspace.track && chartWorkspace.chart) {
    return (
      <div className="app-shell is-playing">
        <GameplayPreview
          chart={chartWorkspace.chart}
          songName={workspace.track.name}
          duration={workspace.track.duration}
          getAudio={transportControls.getElement}
          onBuildChart={chartWorkspace.buildChart}
          onExit={closeGameplay}
        />
      </div>
    );
  }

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
              onPlay={openGameplay}
            />

            {canPlay ? (
              <div className="play-strip">
                <div>
                  <h2>Ready to play</h2>
                  <p className="muted">
                    The preview uses the chart exactly as it is on the timeline — timestamps, lanes and
                    any manual edits included.
                  </p>
                </div>
                <button type="button" className="button button-primary" onClick={openGameplay}>
                  Open gameplay preview
                </button>
              </div>
            ) : null}

            <AnalysisPanel analysis={workspace.analysis} duration={workspace.track.duration} />
          </>
        )}
      </main>

      <footer className="app-footer">
        <span>PANUGO CHART LAB · Phase 3</span>
        <span>Decoding, analysis, chart generation and gameplay stay in this browser tab — no uploads, no accounts.</span>
      </footer>
    </div>
  );
}
