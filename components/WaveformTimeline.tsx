"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AnalysisResult, WaveformPeaks } from "@/lib/analysis/types";
import type { Chart } from "@/lib/chart/types";
import { LANE_COLORS } from "@/lib/chart/palette";
import { formatClock, formatRulerTime } from "@/lib/format";
import type { LayerState } from "./LayerToggles";

const RULER_HEIGHT = 24;
const MARKER_LANE = 30;
const CHART_LANE_HEIGHT = 52;

interface Viewport {
  start: number;
  span: number;
}

interface WaveformTimelineProps {
  peaks: WaveformPeaks;
  duration: number;
  currentTime: number;
  playing: boolean;
  analysis: AnalysisResult | null;
  layers: LayerState;
  chart: Chart | null;
  selectedEventId: string | null;
  onSelectEvent: (id: string) => void;
  onSeek: (time: number) => void;
}

const COLORS = {
  background: "#0b0e13",
  ruler: "#8b95a7",
  grid: "rgba(255,255,255,0.06)",
  wave: "rgba(136, 166, 188, 0.85)",
  waveCore: "rgba(196, 219, 234, 0.55)",
  center: "rgba(255,255,255,0.09)",
  energyFill: "rgba(94, 234, 212, 0.09)",
  energyLine: "rgba(94, 234, 212, 0.45)",
  beat: "rgba(94, 234, 212, 0.75)",
  onset: "rgba(242, 181, 68, 0.85)",
  accent: "#f2b544",
  event: "rgba(167, 139, 250, 0.85)",
  playhead: "#5eead4",
};

export function WaveformTimeline({
  peaks,
  duration,
  currentTime,
  playing,
  analysis,
  layers,
  chart,
  selectedEventId,
  onSelectEvent,
  onSeek,
}: WaveformTimelineProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const dragRef = useRef<{ x: number; start: number; moved: boolean } | null>(null);

  const [size, setSize] = useState({ width: 0, height: 240 });
  const [view, setView] = useState<Viewport>({ start: 0, span: duration });

  const showChart = Boolean(chart && layers.chart && chart.events.length > 0);
  const chartHeight = showChart ? CHART_LANE_HEIGHT : 0;

  const geometry = useCallback(
    (height: number) => {
      const waveTop = RULER_HEIGHT;
      const waveBottom = Math.max(waveTop + 20, height - MARKER_LANE - chartHeight);
      return {
        waveTop,
        waveBottom,
        laneTop: waveBottom,
        chartTop: waveBottom + MARKER_LANE,
        chartHeight,
      };
    },
    [chartHeight],
  );

  useEffect(() => {
    setView({ start: 0, span: Math.max(1, duration) });
  }, [duration, peaks]);

  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      setSize({
        width: Math.max(0, Math.round(rect.width)),
        height: Math.max(120, Math.round(rect.height)),
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const clampView = useCallback(
    (start: number, span: number): Viewport => {
      const minSpan = Math.min(Math.max(1.5, duration / 400), duration);
      const nextSpan = Math.min(Math.max(span, minSpan), Math.max(duration, minSpan));
      const maxStart = Math.max(0, duration - nextSpan);
      return { start: Math.min(Math.max(start, 0), maxStart), span: nextSpan };
    },
    [duration],
  );

  const zoom = useCallback(
    (factor: number, anchorFraction = 0.5) => {
      setView((current) => {
        const anchorTime = current.start + current.span * anchorFraction;
        const nextSpan = current.span * factor;
        return clampView(anchorTime - nextSpan * anchorFraction, nextSpan);
      });
    },
    [clampView],
  );

  // Keep the playhead in view while playing.
  useEffect(() => {
    if (!playing) return;
    setView((current) => {
      const left = current.start;
      const right = current.start + current.span;
      if (currentTime >= left && currentTime <= right - current.span * 0.04) return current;
      return clampView(currentTime - current.span * 0.45, current.span);
    });
  }, [currentTime, playing, clampView]);

  // Wheel zoom anchored at the cursor.
  useEffect(() => {
    const element = wrapRef.current;
    if (!element) return;
    const handleWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < 1) return;
      event.preventDefault();
      const rect = element.getBoundingClientRect();
      const fraction = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
      zoom(Math.exp(event.deltaY * 0.0018), fraction);
    };
    element.addEventListener("wheel", handleWheel, { passive: false });
    return () => element.removeEventListener("wheel", handleWheel);
  }, [zoom]);

  const timeToX = useCallback(
    (time: number) => ((time - view.start) / view.span) * size.width,
    [size.width, view],
  );

  // ---- Base layer: ruler, sections, energy, waveform, markers, chart ---- 
  useEffect(() => {
    const canvas = baseRef.current;
    if (!canvas || size.width === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const context = canvas.getContext("2d");
    if (!context) return;

    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, size.width, size.height);
    context.fillStyle = COLORS.background;
    context.fillRect(0, 0, size.width, size.height);

    const { waveTop, waveBottom, laneTop, chartTop } = geometry(size.height);
    const waveMid = (waveTop + waveBottom) / 2;
    const amplitude = (waveBottom - waveTop) / 2 - 4;
    const xFor = (time: number) => ((time - view.start) / view.span) * size.width;

    // Section tinting behind everything.
    if (analysis && layers.sections) {
      for (const section of analysis.energy.sections) {
        const x0 = xFor(section.start);
        const x1 = xFor(section.end);
        if (x1 < 0 || x0 > size.width) continue;
        context.fillStyle =
          section.label === "loud"
            ? "rgba(242, 181, 68, 0.055)"
            : section.label === "quiet"
              ? "rgba(88, 108, 128, 0.10)"
              : "rgba(94, 234, 212, 0.025)";
        context.fillRect(x0, waveTop, Math.max(1, x1 - x0), waveBottom - waveTop);
        context.strokeStyle = "rgba(255,255,255,0.10)";
        context.setLineDash([2, 4]);
        context.beginPath();
        context.moveTo(Math.round(x0) + 0.5, waveTop);
        context.lineTo(Math.round(x0) + 0.5, waveBottom);
        context.stroke();
        context.setLineDash([]);
        if (section.end - section.start > view.span * 0.08) {
          context.fillStyle = "rgba(139, 149, 167, 0.75)";
          context.font = "10px var(--font-mono, ui-monospace, monospace)";
          context.fillText(section.label.toUpperCase(), Math.max(4, x0 + 6), waveTop + 12);
        }
      }
    }

    // Energy curve.
    if (analysis && layers.energy && analysis.energy.curve.length > 1) {
      const curve = analysis.energy.curve;
      const curveDuration = analysis.energy.curveDuration || duration;
      context.beginPath();
      for (let i = 0; i < curve.length; i++) {
        const time = (i / (curve.length - 1)) * curveDuration;
        const x = xFor(time);
        const y = waveBottom - curve[i] * (waveBottom - waveTop);
        if (i === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
      }
      context.lineTo(size.width, waveBottom);
      context.lineTo(xFor(0), waveBottom);
      context.closePath();
      context.fillStyle = COLORS.energyFill;
      context.fill();
      context.strokeStyle = COLORS.energyLine;
      context.lineWidth = 1;
      context.stroke();
    }

    // Time grid.
    const step = chooseTickStep(view.span, size.width);
    context.font = "10px var(--font-mono, ui-monospace, monospace)";
    context.textBaseline = "middle";
    const firstTick = Math.ceil(view.start / step) * step;
    for (let time = firstTick; time <= view.start + view.span + 1e-6; time += step) {
      const x = Math.round(xFor(time)) + 0.5;
      if (x < 0 || x > size.width) continue;
      context.strokeStyle = COLORS.grid;
      context.beginPath();
      context.moveTo(x, waveTop);
      context.lineTo(x, waveBottom);
      context.stroke();
      context.fillStyle = COLORS.ruler;
      context.fillText(formatRulerTime(time), x + 4, RULER_HEIGHT / 2);
      context.strokeStyle = "rgba(255,255,255,0.18)";
      context.beginPath();
      context.moveTo(x, RULER_HEIGHT - 6);
      context.lineTo(x, RULER_HEIGHT);
      context.stroke();
    }

    // Waveform (min/max buckets, one vertical bar per device pixel).
    const bucketsPerPixel =
      (view.span * peaks.sampleRate) / peaks.bucketSamples / Math.max(1, size.width);
    context.strokeStyle = COLORS.wave;
    context.lineWidth = 1;
    context.beginPath();
    for (let x = 0; x < size.width; x++) {
      const time = view.start + (x / size.width) * view.span;
      const bucketStart = Math.floor((time * peaks.sampleRate) / peaks.bucketSamples);
      const bucketEnd = bucketStart + Math.max(1, Math.ceil(bucketsPerPixel));
      let low = 0;
      let high = 0;
      for (let i = bucketStart; i < bucketEnd; i++) {
        if (i < 0 || i >= peaks.max.length) continue;
        if (peaks.min[i] < low) low = peaks.min[i];
        if (peaks.max[i] > high) high = peaks.max[i];
      }
      const px = x + 0.5;
      context.moveTo(px, waveMid - high * amplitude);
      context.lineTo(px, waveMid - low * amplitude);
    }
    context.stroke();

    context.strokeStyle = COLORS.center;
    context.beginPath();
    context.moveTo(0, Math.round(waveMid) + 0.5);
    context.lineTo(size.width, Math.round(waveMid) + 0.5);
    context.stroke();

    // Marker lane.
    context.fillStyle = "rgba(255,255,255,0.025)";
    context.fillRect(0, laneTop, size.width, MARKER_LANE);
    context.strokeStyle = "rgba(255,255,255,0.08)";
    context.beginPath();
    context.moveTo(0, laneTop + 0.5);
    context.lineTo(size.width, laneTop + 0.5);
    context.stroke();

    if (analysis) {
      const inView = (time: number) => time >= view.start && time <= view.start + view.span;

      if (layers.beats) {
        const stride = analysis.beats.length / Math.max(1, size.width) > 1.2 ? 2 : 1;
        context.strokeStyle = COLORS.beat;
        context.globalAlpha = 0.28;
        context.beginPath();
        for (let i = 0; i < analysis.beats.length; i += stride) {
          const time = analysis.beats[i];
          if (!inView(time)) continue;
          const x = Math.round(xFor(time)) + 0.5;
          context.moveTo(x, waveTop + 6);
          context.lineTo(x, waveBottom);
        }
        context.stroke();
        context.globalAlpha = 1;
        context.fillStyle = COLORS.beat;
        for (let i = 0; i < analysis.beats.length; i += stride) {
          const time = analysis.beats[i];
          if (!inView(time)) continue;
          context.fillRect(Math.round(xFor(time)), laneTop + 4, 1.5, 8);
        }
      }

      if (layers.onsets) {
        const stride = analysis.onsets.length / Math.max(1, size.width) > 2.4 ? 2 : 1;
        context.fillStyle = COLORS.onset;
        for (let i = 0; i < analysis.onsets.length; i += stride) {
          const onset = analysis.onsets[i];
          if (!inView(onset.time)) continue;
          const height = 5 + Math.round(onset.strength * 9);
          context.fillRect(Math.round(xFor(onset.time)), laneTop + MARKER_LANE - 4 - height, 1.5, height);
        }
      }

      if (layers.accents) {
        context.strokeStyle = "rgba(242, 181, 68, 0.22)";
        context.lineWidth = 1;
        context.beginPath();
        for (const accent of analysis.accents) {
          if (!inView(accent.time)) continue;
          const x = Math.round(xFor(accent.time)) + 0.5;
          context.moveTo(x, waveTop + (waveBottom - waveTop) * 0.45);
          context.lineTo(x, waveBottom);
        }
        context.stroke();
        context.fillStyle = COLORS.accent;
        for (const accent of analysis.accents) {
          if (!inView(accent.time)) continue;
          const x = xFor(accent.time);
          const y = laneTop + 12;
          const radius = 2.4 + accent.score * 2.6;
          context.beginPath();
          context.moveTo(x, y - radius);
          context.lineTo(x + radius, y);
          context.lineTo(x, y + radius);
          context.lineTo(x - radius, y);
          context.closePath();
          context.fill();
        }
      }

      if (layers.events) {
        context.strokeStyle = COLORS.event;
        context.globalAlpha = 0.22;
        context.lineWidth = 1;
        context.beginPath();
        for (const event of analysis.events) {
          if (!inView(event.time)) continue;
          const x = Math.round(xFor(event.time)) + 0.5;
          context.moveTo(x, waveTop);
          context.lineTo(x, waveBottom);
        }
        context.stroke();
        context.globalAlpha = 1;
        context.fillStyle = COLORS.event;
        for (const event of analysis.events) {
          if (!inView(event.time)) continue;
          const x = Math.round(xFor(event.time));
          context.fillRect(x, laneTop + MARKER_LANE - 3, 2, 3);
        }
      }
    }

    // Chart lane: four rows, one per gameplay lane.
    if (showChart && chart) {
      const rowHeight = CHART_LANE_HEIGHT / 4;
      context.fillStyle = "rgba(255,255,255,0.018)";
      context.fillRect(0, chartTop, size.width, CHART_LANE_HEIGHT);

      for (let lane = 0; lane < 4; lane++) {
        const y = chartTop + lane * rowHeight;
        if (lane % 2 === 1) {
          context.fillStyle = "rgba(255,255,255,0.018)";
          context.fillRect(0, y, size.width, rowHeight);
        }
        context.strokeStyle = "rgba(255,255,255,0.055)";
        context.beginPath();
        context.moveTo(0, Math.round(y) + 0.5);
        context.lineTo(size.width, Math.round(y) + 0.5);
        context.stroke();
        context.fillStyle = `${LANE_COLORS[lane as 0 | 1 | 2 | 3]}99`;
        context.font = "8px var(--font-mono, ui-monospace, monospace)";
        context.textBaseline = "middle";
        context.fillText(String(lane), 3, y + rowHeight / 2);
      }
      context.strokeStyle = "rgba(255,255,255,0.08)";
      context.beginPath();
      context.moveTo(0, chartTop + 0.5);
      context.lineTo(size.width, chartTop + 0.5);
      context.stroke();

      const selected = selectedEventId
        ? chart.events.find((event) => event.id === selectedEventId)
        : undefined;

      if (selected) {
        const x = Math.round(xFor(selected.time)) + 0.5;
        if (x >= 0 && x <= size.width) {
          context.strokeStyle = "rgba(255,255,255,0.4)";
          context.setLineDash([3, 4]);
          context.beginPath();
          context.moveTo(x, waveTop);
          context.lineTo(x, chartTop + CHART_LANE_HEIGHT);
          context.stroke();
          context.setLineDash([]);
        }
      }

      for (const event of chart.events) {
        const x = xFor(event.time);
        if (x < -8 || x > size.width + 8) continue;
        const y = chartTop + event.lane * rowHeight;
        const isSelected = event.id === selectedEventId;
        const height = rowHeight - (isSelected ? 6 : 9);
        const width = isSelected ? 8 : 5;
        context.fillStyle = LANE_COLORS[event.lane];
        context.globalAlpha = event.manual ? 0.95 : 0.82;
        context.fillRect(Math.round(x - width / 2), y + (rowHeight - height) / 2, width, height);
        context.globalAlpha = 1;
        if (event.manual) {
          context.fillStyle = "rgba(255,255,255,0.85)";
          context.fillRect(Math.round(x) - 1, y + 2, 2, 2);
        }
        if (isSelected) {
          context.strokeStyle = "#ffffff";
          context.lineWidth = 1.2;
          context.strokeRect(
            Math.round(x - width / 2) + 0.5,
            y + (rowHeight - height) / 2 + 0.5,
            width - 1,
            height - 1,
          );
          context.lineWidth = 1;
        }
      }
    }
  }, [peaks, size, view, layers, analysis, duration, chart, selectedEventId, showChart, geometry]);

  // ---- Overlay: playhead + played region ----
  useEffect(() => {
    const canvas = overlayRef.current;
    if (!canvas || size.width === 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(size.width * dpr);
    canvas.height = Math.round(size.height * dpr);
    const context = canvas.getContext("2d");
    if (!context) return;
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
    context.clearRect(0, 0, size.width, size.height);

    const { waveTop, waveBottom } = geometry(size.height);
    const x = timeToX(currentTime);

    if (x >= 0 && x <= size.width) {
      context.fillStyle = "rgba(94, 234, 212, 0.05)";
      context.fillRect(0, waveTop, x, waveBottom - waveTop);
      context.strokeStyle = COLORS.playhead;
      context.lineWidth = 1.5;
      context.beginPath();
      context.moveTo(Math.round(x) + 0.5, waveTop - 6);
      context.lineTo(Math.round(x) + 0.5, size.height);
      context.stroke();

      context.fillStyle = COLORS.playhead;
      context.beginPath();
      context.moveTo(x - 5, waveTop - 6);
      context.lineTo(x + 5, waveTop - 6);
      context.lineTo(x, waveTop + 2);
      context.closePath();
      context.fill();
    }
  }, [currentTime, size, view, timeToX, geometry]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { x: event.clientX, start: view.start, moved: false };
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = event.clientX - drag.x;
    if (!drag.moved && Math.abs(delta) < 5) return;
    drag.moved = true;
    setView(clampView(drag.start - (delta / Math.max(1, size.width)) * view.span, view.span));
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag) return;
    if (drag.moved) return;

    const rect = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;

    // Chart markers are selectable targets; everything else seeks.
    if (showChart && chart && localY >= geometry(size.height).chartTop) {
      const rowHeight = CHART_LANE_HEIGHT / 4;
      const lane = Math.min(
        3,
        Math.max(0, Math.floor((localY - geometry(size.height).chartTop) / rowHeight)),
      );
      let bestId: string | null = null;
      let bestDistance = 7;
      for (const chartEvent of chart.events) {
        if (chartEvent.lane !== lane) continue;
        const distance = Math.abs(
          ((chartEvent.time - view.start) / view.span) * size.width - localX,
        );
        if (distance < bestDistance) {
          bestDistance = distance;
          bestId = chartEvent.id;
        }
      }
      if (bestId) {
        onSelectEvent(bestId);
        return;
      }
    }

    const fraction = Math.min(1, Math.max(0, localX / Math.max(1, rect.width)));
    onSeek(view.start + fraction * view.span);
  };

  const zoomLabel = useMemo(() => {
    const factor = duration / Math.max(0.001, view.span);
    return `${factor < 10 ? factor.toFixed(1) : Math.round(factor)}×`;
  }, [duration, view.span]);

  return (
    <section className="panel timeline-panel" aria-label="Waveform and timeline">
      <div className="timeline-head">
        <div className="timeline-title">
          <h2>Waveform</h2>
          <span className="muted">
            {formatClock(view.start)} – {formatClock(Math.min(duration, view.start + view.span))}
          </span>
        </div>
        <div className="zoom-controls">
          <span className="zoom-label" aria-label="Zoom level">
            {zoomLabel}
          </span>
          <button type="button" className="icon-button" onClick={() => zoom(1.7)} aria-label="Zoom out" title="Zoom out">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M5 12h14" strokeLinecap="round" />
            </svg>
          </button>
          <button type="button" className="icon-button" onClick={() => zoom(0.588)} aria-label="Zoom in" title="Zoom in">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M12 5v14M5 12h14" strokeLinecap="round" />
            </svg>
          </button>
          <button
            type="button"
            className="button button-ghost button-small"
            onClick={() => setView({ start: 0, span: Math.max(1, duration) })}
          >
            Fit
          </button>
        </div>
      </div>

      <div
        ref={wrapRef}
        className="waveform-wrap"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        role="application"
        aria-label="Waveform. Click to seek, click a chart marker to select it, drag to pan, scroll to zoom."
      >
        <canvas ref={baseRef} className="waveform-canvas" />
        <canvas ref={overlayRef} className="waveform-canvas waveform-overlay" />
      </div>

      <p className="timeline-hint">
        Click or tap to seek · Drag to pan · Scroll to zoom · Click a chart tile to inspect it · Space
        plays/pauses · ← → nudges 1s
      </p>
    </section>
  );
}

function chooseTickStep(span: number, width: number): number {
  const targetTicks = Math.max(2, Math.floor(width / 95));
  const raw = span / targetTicks;
  const candidates = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  for (const candidate of candidates) if (candidate >= raw) return candidate;
  return 900;
}
