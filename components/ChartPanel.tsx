"use client";

import { useState } from "react";
import type { ChartWorkspace } from "@/hooks/useChart";
import { chartFileName, chartToCsv, chartToJson } from "@/lib/chart/export";
import { LANE_COLORS, LANE_NAMES } from "@/lib/chart/palette";
import { densityBuckets } from "@/lib/chart/stats";
import type { ChartEvent, ChartEventSource, Lane } from "@/lib/chart/types";
import { formatClock, formatPercent } from "@/lib/format";

interface ChartPanelProps {
  chartWorkspace: ChartWorkspace;
  currentTime: number;
  onSeek: (time: number) => void;
  onPlay: () => void;
}

const SOURCE_LABELS: Record<ChartEventSource, string> = {
  beat: "Main beat",
  kick: "Kick / bass",
  snare: "Snare",
  hat: "Hats",
  tonal: "Tonal",
  accent: "Accent",
  manual: "Manual",
};

export function ChartPanel({ chartWorkspace, currentTime, onSeek, onPlay }: ChartPanelProps) {
  const {
    chart,
    stats,
    settings,
    settingsDirty,
    selectedEvent,
    message,
    canUndo,
    addAt,
    removeSelected,
    changeLane,
    nudgeSelected,
    undo,
  } = chartWorkspace;
  const [downloadNote, setDownloadNote] = useState<string | null>(null);

  const download = (kind: "json" | "csv") => {
    if (!chart) return;
    const contents = kind === "json" ? chartToJson(chart) : chartToCsv(chart);
    const name = chartFileName(chart, kind);
    const blob = new Blob([contents], {
      type: kind === "json" ? "application/json" : "text/csv",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = name;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setDownloadNote(`Downloaded ${name}`);
  };

  if (!chart || !stats) {
    return (
      <section className="panel chart-panel chart-empty" aria-label="Generated chart">
        <div>
          <h2>Chart</h2>
          <p className="muted">
            No chart yet. Generate one from the analysis to place four-lane tiles on the timeline,
            inspect them and export JSON or CSV. Nothing is charted until you press{" "}
            <strong>Generate chart</strong>.
          </p>
        </div>
        <ul className="empty-checklist">
          <li>Easy / Hard</li>
          <li>Musical event selection</li>
          <li>Lane patterns</li>
          <li>Editable tiles</li>
          <li>JSON + CSV export</li>
        </ul>
      </section>
    );
  }

  const peakDensity = Math.max(1, ...densityBuckets(chart, 96));
  const buckets = densityBuckets(chart, 96);

  return (
    <section className="panel chart-panel" aria-label="Generated chart">
      <div className="chart-head">
        <div className="chart-title">
          <h2>Chart</h2>
          <span className={`difficulty-badge difficulty-${chart.difficulty}`}>
            {chart.difficulty === "easy" ? "Easy" : "Hard"}
          </span>
          <span className="muted mono">
            {stats.totalEvents.toLocaleString()} tiles · {stats.tilesPerMinute} / min
          </span>
        </div>
        <div className="chart-export">
          <button
            type="button"
            className="button button-primary button-small play-chart-button"
            onClick={onPlay}
            disabled={chart.events.length === 0}
            title="Play this chart in the falling-tile preview"
          >
            Play preview
          </button>
          <button
            type="button"
            className="button button-small"
            onClick={() => download("json")}
            disabled={chart.events.length === 0}
          >
            Export JSON
          </button>
          <button
            type="button"
            className="button button-small"
            onClick={() => download("csv")}
            disabled={chart.events.length === 0}
          >
            Export CSV
          </button>
        </div>
      </div>

      {settingsDirty ? (
        <div className="notice notice-warn chart-notice" role="status">
          <strong>Settings changed</strong>
          <span>
            The chart below still uses the previous settings. Press <strong>Generate chart</strong>{" "}
            to apply the new ones.
          </span>
        </div>
      ) : null}

      <div className="chart-stat-grid">
        <ChartStat label="Tiles" value={stats.totalEvents.toLocaleString()} note="four-lane events" primary />
        <ChartStat label="Tiles / min" value={String(stats.tilesPerMinute)} note="chart density" />
        <ChartStat
          label="Avg gap"
          value={stats.averageGap > 0 ? `${(stats.averageGap * 1000).toFixed(0)} ms` : "—"}
          note={stats.minGap === null ? "single tile" : `closest ${(stats.minGap * 1000).toFixed(0)} ms`}
        />
        <ChartStat label="On beat" value={formatPercent(stats.beatAlignedShare, 0)} note={`${stats.onBeatEvents} tiles`} />
        <ChartStat label="Off-beat" value={String(stats.offBeatEvents)} note="syncopated detail" />
        <ChartStat label="Accent-based" value={String(stats.accentEvents)} note={`${stats.manualEvents} manual`} />
      </div>

      <div className="chart-analysis-grid">
        <div className="result-card">
          <div className="card-head">
            <h3>Lane distribution</h3>
            <span className="muted mono">{stats.longestLaneRun} max run</span>
          </div>
          <ul className="lane-distribution">
            {([0, 1, 2, 3] as Lane[]).map((lane) => (
              <li key={lane}>
                <span className="lane-swatch" style={{ background: LANE_COLORS[lane] }} aria-hidden="true" />
                <span className="lane-name">{LANE_NAMES[lane]}</span>
                <span className="lane-track">
                  <span
                    className="lane-fill"
                    style={{
                      width: `${Math.max(1.5, stats.laneShare[lane] * 100)}%`,
                      background: LANE_COLORS[lane],
                    }}
                  />
                </span>
                <span className="mono lane-value">
                  {stats.laneCounts[lane]} · {formatPercent(stats.laneShare[lane], 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>

        <div className="result-card">
          <div className="card-head">
            <h3>Tile density</h3>
            <span className="muted mono">
              {stats.densityPerSecond.toFixed(2)} tiles/s
            </span>
          </div>
          <DensityChart buckets={buckets} peak={peakDensity} duration={chart.song.duration} />
          <dl className="micro-stats">
            <div>
              <dt>Song</dt>
              <dd>{formatClock(chart.song.duration)}</dd>
            </div>
            <div>
              <dt>BPM</dt>
              <dd>{chart.analysis.bpm > 0 ? chart.analysis.bpm.toFixed(1) : "—"}</dd>
            </div>
            <div>
              <dt>Difficulty</dt>
              <dd>{chart.difficulty === "easy" ? "Easy" : "Hard"}</dd>
            </div>
            <div>
              <dt>Format</dt>
              <dd>v{chart.formatVersion}</dd>
            </div>
          </dl>
        </div>
      </div>

      <div className="chart-edit-card">
        <div className="card-head">
          <h3>Tile inspector</h3>
          <span className="muted">Click a marker in the chart lane to select it</span>
        </div>

        {selectedEvent ? (
          <EventDetails event={selectedEvent} />
        ) : (
          <p className="muted chart-inspector-empty">
            Nothing selected. Markers are grouped by lane below the waveform; the current playhead is{" "}
            <span className="mono">{formatClock(currentTime, true)}</span>.
          </p>
        )}

        <div className="edit-toolbar">
          <div className="edit-group">
            <button type="button" className="button button-small" onClick={() => addAt(currentTime)}>
              Add tile at playhead
            </button>
            <button
              type="button"
              className="button button-small button-ghost"
              onClick={undo}
              disabled={!canUndo}
            >
              Undo edit
            </button>
          </div>

          <div className="edit-group edit-lanes" role="group" aria-label="Selected tile lane">
            <span className="edit-label">Lane</span>
            {([0, 1, 2, 3] as Lane[]).map((lane) => (
              <button
                key={lane}
                type="button"
                className={`lane-button${selectedEvent?.lane === lane ? " is-active" : ""}`}
                style={{ borderColor: LANE_COLORS[lane] }}
                onClick={() => changeLane(lane)}
                disabled={!selectedEvent}
                aria-label={`Move selected tile to lane ${lane}`}
                title={LANE_NAMES[lane]}
              >
                {lane}
              </button>
            ))}
          </div>

          <div className="edit-group">
            <span className="edit-label">Nudge</span>
            <button
              type="button"
              className="button button-small button-ghost"
              onClick={() => nudgeSelected(-0.02)}
              disabled={!selectedEvent}
              title="Move 20 ms earlier"
            >
              −20 ms
            </button>
            <button
              type="button"
              className="button button-small button-ghost"
              onClick={() => nudgeSelected(0.02)}
              disabled={!selectedEvent}
              title="Move 20 ms later"
            >
              +20 ms
            </button>
            <button
              type="button"
              className="button button-small button-ghost"
              onClick={() => selectedEvent && onSeek(selectedEvent.time)}
              disabled={!selectedEvent}
            >
              Seek to tile
            </button>
            <button
              type="button"
              className="button button-small button-danger"
              onClick={removeSelected}
              disabled={!selectedEvent}
            >
              Delete tile
            </button>
          </div>
        </div>

        <p className="chart-edit-hint muted">
          Delete removes the selected tile · Ctrl/⌘ + Z undoes the last edit · edits persist while
          you play, seek and toggle layers.
        </p>

        {message ? (
          <p className="chart-message" role="status" aria-live="polite">
            {message}
          </p>
        ) : null}
        {downloadNote ? (
          <p className="chart-message" role="status" aria-live="polite">
            {downloadNote}
          </p>
        ) : null}
      </div>

      <p className="chart-settings-note muted">
        Generated with density {Math.round(settings.density * 100)}% · minimum gap{" "}
        {Math.round(settings.minSpacing * 1000)} ms · accent sensitivity{" "}
        {Math.round(settings.accentSensitivity * 100)}% · off-beat detail{" "}
        {Math.round(settings.offbeatInclusion * 100)}% · variation{" "}
        {Math.round(settings.variation * 100)}% · pulse focus{" "}
        {Math.round(settings.beatPriority * 100)}% · seed {settings.seed}
      </p>
    </section>
  );
}

function ChartStat({
  label,
  value,
  note,
  primary,
}: {
  label: string;
  value: string;
  note: string;
  primary?: boolean;
}) {
  return (
    <div className={`stat${primary ? " stat-primary" : ""}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="stat-note">{note}</span>
    </div>
  );
}

function EventDetails({ event }: { event: ChartEvent }) {
  return (
    <div className="event-details">
      <div className="event-ident">
        <span
          className="event-lane-chip"
          style={{ background: `${LANE_COLORS[event.lane]}22`, color: LANE_COLORS[event.lane], borderColor: `${LANE_COLORS[event.lane]}55` }}
        >
          Lane {event.lane}
        </span>
        <span className="mono event-id">{event.id}</span>
        <span className="mono event-time">{formatClock(event.time, true)}</span>
        <span className="muted">{SOURCE_LABELS[event.source]}</span>
        {event.manual ? <span className="manual-tag">Manual</span> : null}
      </div>
      <dl className="event-metrics">
        <div>
          <dt>Strength</dt>
          <dd>{formatPercent(event.strength, 0)}</dd>
        </div>
        <div>
          <dt>Accent score</dt>
          <dd>{formatPercent(event.accentScore, 0)}</dd>
        </div>
        <div>
          <dt>On beat</dt>
          <dd>{event.onBeat ? "Yes" : "No"}</dd>
        </div>
        <div>
          <dt>Band mix</dt>
          <dd>
            {event.band
              ? `L ${formatPercent(event.band.low, 0)} · M ${formatPercent(event.band.mid, 0)} · H ${formatPercent(event.band.high, 0)}`
              : "—"}
          </dd>
        </div>
      </dl>
    </div>
  );
}

function DensityChart({
  buckets,
  peak,
  duration,
}: {
  buckets: number[];
  peak: number;
  duration: number;
}) {
  const width = 480;
  const height = 64;
  const barWidth = width / buckets.length;
  return (
    <div className="density-chart">
      <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-label="Tile density across the song">
        {buckets.map((count, index) => {
          const barHeight = count === 0 ? 1 : Math.max(3, (count / peak) * (height - 6));
          return (
            <rect
              key={index}
              x={index * barWidth + 0.4}
              y={height - barHeight}
              width={Math.max(1, barWidth - 0.8)}
              height={barHeight}
              fill={count === 0 ? "rgba(255,255,255,0.06)" : "rgba(94,234,212,0.66)"}
            />
          );
        })}
      </svg>
      <div className="density-axis mono">
        <span>0:00</span>
        <span>{formatClock(duration / 2)}</span>
        <span>{formatClock(duration)}</span>
      </div>
    </div>
  );
}
