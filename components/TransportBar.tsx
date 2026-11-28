"use client";

import type { AnalysisState } from "@/hooks/useWorkspace";
import { formatClock } from "@/lib/format";

interface TransportBarProps {
  playing: boolean;
  ready: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  analysis: AnalysisState;
  hasTrack: boolean;
  onToggle: () => void;
  onRestart: () => void;
  onSeek: (time: number) => void;
  onVolume: (value: number) => void;
  onMute: () => void;
  onAnalyze: () => void;
  onCancelScan?: () => void;
}

export function TransportBar(props: TransportBarProps) {
  const { analysis } = props;
  const running = analysis.status === "running";

  return (
    <section className="panel transport" aria-label="Transport">
      <div className="transport-main">
        <div className="button-group">
          <button
            type="button"
            className="icon-button"
            onClick={props.onRestart}
            title="Restart from the beginning"
            aria-label="Restart from the beginning"
            disabled={!props.ready}
          >
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M4 5v14" strokeLinecap="round" />
              <path d="M20 5L9 12l11 7V5z" strokeLinejoin="round" />
            </svg>
          </button>
          <button
            type="button"
            className="icon-button icon-button-primary"
            onClick={props.onToggle}
            aria-label={props.playing ? "Pause" : "Play"}
            title={props.playing ? "Pause" : "Play"}
            disabled={!props.ready}
          >
            {props.playing ? (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <rect x="6" y="4" width="4" height="16" rx="1" />
                <rect x="14" y="4" width="4" height="16" rx="1" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                <path d="M7 4l13 8-13 8V4z" />
              </svg>
            )}
          </button>
        </div>

        <div className="clock" aria-live="off">
          <span className="clock-now">{formatClock(props.currentTime, true)}</span>
          <span className="clock-sep">/</span>
          <span className="clock-total">{formatClock(props.duration)}</span>
        </div>

        <label className="volume">
          <button
            type="button"
            className="volume-icon"
            onClick={props.onMute}
            aria-label={props.muted ? "Unmute" : "Mute"}
            title={props.muted ? "Unmute" : "Mute"}
          >
            {props.muted || props.volume === 0 ? (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 9v6h4l5 4V5L8 9H4z" strokeLinejoin="round" />
                <path d="M17 9l4 6M21 9l-4 6" strokeLinecap="round" />
              </svg>
            ) : (
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8">
                <path d="M4 9v6h4l5 4V5L8 9H4z" strokeLinejoin="round" />
                <path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12" strokeLinecap="round" />
              </svg>
            )}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={props.muted ? 0 : props.volume}
            onChange={(event) => props.onVolume(Number(event.target.value))}
            aria-label="Volume"
          />
        </label>
      </div>

      <div className="transport-tail">
        <div className="seek-buttons">
          <button type="button" className="button button-ghost" onClick={() => props.onSeek(Math.max(0, props.currentTime - 5))}>
            −5s
          </button>
          <button type="button" className="button button-ghost" onClick={() => props.onSeek(props.currentTime + 5)}>
            +5s
          </button>
        </div>

        <button
          type="button"
          className="button button-accent analyze-button"
          onClick={props.onAnalyze}
          disabled={!props.hasTrack || running}
        >
          {running ? "Analysing…" : analysis.status === "ready" ? "Re-analyse" : "Analyze"}
        </button>
      </div>

      {running ? (
        <div className="progress" role="status" aria-live="polite">
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${Math.round(analysis.progress * 100)}%` }} />
          </div>
          <span className="progress-label">
            {analysis.label} · {Math.round(analysis.progress * 100)}%
          </span>
        </div>
      ) : null}

      {analysis.status === "error" && analysis.error ? (
        <div className="notice notice-error transport-notice" role="alert">
          <strong>Analysis failed.</strong>
          <span>{analysis.error}</span>
        </div>
      ) : null}
    </section>
  );
}
