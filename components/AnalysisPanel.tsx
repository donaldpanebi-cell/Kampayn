"use client";

import type { AnalysisState } from "@/hooks/useWorkspace";
import type { AnalysisResult, BandName, BeatEventCandidate } from "@/lib/analysis/types";
import { formatClock, formatPercent } from "@/lib/format";

interface AnalysisPanelProps {
  analysis: AnalysisState;
  duration: number;
}

const BANDS: Array<{ key: BandName; label: string; range: string; color: string }> = [
  { key: "low", label: "Low", range: "20–150 Hz", color: "#f97362" },
  { key: "lowMid", label: "Low-mid", range: "150–500 Hz", color: "#f2b544" },
  { key: "mid", label: "Mid", range: "0.5–2 kHz", color: "#8fd694" },
  { key: "highMid", label: "High-mid", range: "2–6 kHz", color: "#5eead4" },
  { key: "high", label: "High", range: "6–11 kHz", color: "#a78bfa" },
];

const KIND_LABELS: Record<BeatEventCandidate["kind"], string> = {
  kick: "Kick / low",
  snare: "Snare",
  hat: "Hats",
  tonal: "Tonal",
  accent: "Other",
};

export function AnalysisPanel({ analysis, duration }: AnalysisPanelProps) {
  if (analysis.status === "idle") {
    return (
      <section className="panel results-panel results-empty">
        <div>
          <h2>Analysis</h2>
          <p className="muted">
            Run <strong>Analyze</strong> to extract tempo, pulse, transients, energy and band content
            from the loaded audio. Nothing is predicted before the audio is measured.
          </p>
        </div>
        <ul className="empty-checklist">
          <li>Tempo &amp; pulse</li>
          <li>Transient onsets</li>
          <li>Energy sections</li>
          <li>Low / mid / high balance</li>
          <li>Accent candidates</li>
        </ul>
      </section>
    );
  }

  if (analysis.status === "running") {
    return (
      <section className="panel results-panel results-empty">
        <div>
          <h2>Analysis in progress</h2>
          <p className="muted">{analysis.label || "Working through the audio…"}</p>
        </div>
        <div className="skeleton-grid" aria-hidden="true">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      </section>
    );
  }

  if (analysis.status === "error") {
    return (
      <section className="panel results-panel results-empty">
        <h2>Analysis unavailable</h2>
        <p className="muted">
          No results are shown because the pipeline did not finish. Nothing here is estimated or
          invented — fix the error above and run Analysis again.
        </p>
      </section>
    );
  }

  const result = analysis.result;
  if (!result) return null;

  const onBeatEvents = result.events.filter((event) => event.onBeat).length;

  return (
    <section className="panel results-panel">
      <div className="results-head">
        <h2>Analysis</h2>
        <span className="muted">
          {result.analyzerVersion} · {result.meta.frameCount.toLocaleString()} frames · hop{" "}
          {(result.meta.hopSeconds * 1000).toFixed(1)} ms
        </span>
      </div>

      <StatRow result={result} duration={duration} />

      <div className="results-grid">
        <div className="result-card">
          <div className="card-head">
            <h3>Energy</h3>
            <span className="muted mono">{result.energy.averageDb.toFixed(1)} dB avg</span>
          </div>
          <EnergySparkline result={result} />
          <dl className="micro-stats">
            <div>
              <dt>Peak</dt>
              <dd>{result.energy.peakDb.toFixed(1)} dB</dd>
            </div>
            <div>
              <dt>Dynamic range</dt>
              <dd>{result.energy.dynamicRangeDb.toFixed(1)} dB</dd>
            </div>
            <div>
              <dt>Sections</dt>
              <dd>{result.energy.sections.length}</dd>
            </div>
          </dl>
          <ul className="section-list">
            {result.energy.sections.slice(0, 8).map((section, index) => (
              <li key={`${section.start}-${index}`}>
                <span className={`level-dot level-${section.label}`} aria-hidden="true" />
                <span className="mono section-time">
                  {formatClock(section.start)} – {formatClock(section.end)}
                </span>
                <span className="section-level">{section.label}</span>
                <span className="mono muted">{section.loudnessDb.toFixed(1)} dB</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="result-card">
          <div className="card-head">
            <h3>Frequency balance</h3>
            <span className="muted">dominant: {dominantLabel(result.frequency.dominantBand)}</span>
          </div>
          <ul className="band-list">
            {BANDS.map((band) => {
              const share = result.frequency.share[band.key];
              return (
                <li key={band.key} className={result.frequency.dominantBand === band.key ? "is-dominant" : ""}>
                  <div className="band-label">
                    <span>{band.label}</span>
                    <span className="muted mono">{band.range}</span>
                  </div>
                  <div className="band-track">
                    <div
                      className="band-fill"
                      style={{ width: `${Math.max(2, share * 100)}%`, background: band.color }}
                    />
                  </div>
                  <span className="band-value mono">{formatPercent(share, 0)}</span>
                </li>
              );
            })}
          </ul>
          <div className="card-foot">
            <h3>Accent candidates</h3>
            <p className="muted">
              {result.events.length} events selected · {formatPercent(result.events.length ? onBeatEvents / result.events.length : 0, 0)} on the
              tracked pulse
            </p>
          </div>
          <ul className="kind-list">
            {(Object.keys(KIND_LABELS) as Array<BeatEventCandidate["kind"]>).map((kind) => {
              const count = result.events.filter((event) => event.kind === kind).length;
              if (count === 0) return null;
              return (
                <li key={kind}>
                  <span>{KIND_LABELS[kind]}</span>
                  <span className="mono">{count}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>

      {result.meta.warnings.length > 0 ? (
        <div className="notice notice-warn">
          <strong>Read before charting</strong>
          <ul>
            {result.meta.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function StatRow({ result, duration }: { result: AnalysisResult; duration: number }) {
  return (
    <div className="stat-grid">
      <div className="stat stat-primary">
        <span className="stat-label">Tempo</span>
        <span className="stat-value">
          {result.bpm > 0 ? result.bpm.toFixed(1) : "—"}
          <span className="stat-unit">BPM</span>
        </span>
        <div className="confidence" title={`Tempo confidence ${formatPercent(result.bpmConfidence, 0)}`}>
          <div className="confidence-fill" style={{ width: `${Math.round(result.bpmConfidence * 100)}%` }} />
        </div>
        <span className="stat-note">
          {result.bpmConfidence < 0.2 ? "low confidence" : "confidence"}
        </span>
      </div>
      <div className="stat">
        <span className="stat-label">Beats</span>
        <span className="stat-value">{result.beats.length.toLocaleString()}</span>
        <span className="stat-note">tracked pulse</span>
      </div>
      <div className="stat">
        <span className="stat-label">Onsets</span>
        <span className="stat-value">{result.onsets.length.toLocaleString()}</span>
        <span className="stat-note">detected transients</span>
      </div>
      <div className="stat">
        <span className="stat-label">Accents</span>
        <span className="stat-value">{result.accents.length.toLocaleString()}</span>
        <span className="stat-note">{result.events.length} gameplay candidates</span>
      </div>
      <div className="stat">
        <span className="stat-label">Duration</span>
        <span className="stat-value">{formatClock(result.duration || duration)}</span>
        <span className="stat-note">analysed at {result.analysisSampleRate / 1000} kHz</span>
      </div>
    </div>
  );
}

function EnergySparkline({ result }: { result: AnalysisResult }) {
  const curve = result.energy.curve;
  if (curve.length < 2) {
    return <div className="sparkline-empty muted">Energy curve unavailable</div>;
  }
  const width = 600;
  const height = 96;
  const points = curve.map((value, index) => {
    const x = (index / (curve.length - 1)) * width;
    const y = height - Math.max(0.02, Math.min(1, value)) * (height - 6);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });
  const area = `M0,${height} L${points.join(" L")} L${width},${height} Z`;

  return (
    <svg
      className="sparkline"
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      role="img"
      aria-label="Short-term loudness curve"
    >
      <defs>
        <linearGradient id="energy-gradient" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#5eead4" stopOpacity="0.42" />
          <stop offset="100%" stopColor="#5eead4" stopOpacity="0.02" />
        </linearGradient>
      </defs>
      <path d={area} fill="url(#energy-gradient)" />
      <polyline points={points.join(" ")} fill="none" stroke="#5eead4" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function dominantLabel(band: BandName): string {
  return BANDS.find((item) => item.key === band)?.label ?? band;
}
