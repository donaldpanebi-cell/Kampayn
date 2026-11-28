"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LANE_COLORS, LANE_NAMES } from "@/lib/chart/palette";
import type { Chart, ChartDifficulty, Lane } from "@/lib/chart/types";
import { formatClock, formatPercent } from "@/lib/format";
import {
  GAMEPLAY_CONFIG,
  laneForCode,
} from "@/lib/game/config";
import {
  countdownFinished,
  countdownNumber,
  preRollSongTime,
  songCompleted,
} from "@/lib/game/clock";
import { drawGame } from "@/lib/game/draw";
import { emptySnapshot, GameEngine } from "@/lib/game/engine";
import { computeLayout, type BoardLayout } from "@/lib/game/layout";
import type { GameEffect, GameSnapshot, Judgement } from "@/lib/game/types";

type Phase = "ready" | "countdown" | "playing" | "paused" | "complete";

interface GameplayPreviewProps {
  chart: Chart;
  songName: string;
  duration: number;
  /** Returns the backing <audio> element owned by the workspace transport. */
  getAudio: () => HTMLAudioElement | null;
  /** Build the other difficulty from the current analysis settings. */
  onBuildChart: (difficulty: ChartDifficulty) => Chart | null;
  onExit: () => void;
}

interface GameResult {
  snapshot: GameSnapshot;
  difficulty: ChartDifficulty;
  songName: string;
  duration: number;
  totalTiles: number;
}

const DIFFICULTY_LABEL: Record<ChartDifficulty, string> = { easy: "Easy", hard: "Hard" };
const LANE_ORDER: Lane[] = [0, 1, 2, 3];

export function GameplayPreview({
  chart,
  songName,
  duration,
  getAudio,
  onBuildChart,
  onExit,
}: GameplayPreviewProps) {
  const [phase, setPhase] = useState<Phase>("ready");
  const [picked, setPicked] = useState<ChartDifficulty>(chart.difficulty);
  const [alternate, setAlternate] = useState<Chart | null>(null);
  const [activeDifficulty, setActiveDifficulty] = useState<ChartDifficulty>(chart.difficulty);
  const [hud, setHud] = useState<GameSnapshot>(() => emptySnapshot());
  const [result, setResult] = useState<GameResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pausedAt, setPausedAt] = useState(0);

  const otherDifficulty: ChartDifficulty = chart.difficulty === "easy" ? "hard" : "easy";

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const layoutRef = useRef<BoardLayout | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const sessionChartRef = useRef<Chart>(chart);
  const phaseRef = useRef<Phase>("ready");
  const effectsRef = useRef<GameEffect[]>([]);
  const effectIdRef = useRef(0);
  const countdownStartRef = useRef(0);
  const pausedTimeRef = useRef(0);
  const finishedRef = useRef(false);
  const progressFillRef = useRef<HTMLSpanElement | null>(null);
  const progressTimeRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Build the other difficulty once so the ready screen can show both counts.
  useEffect(() => {
    setAlternate(onBuildChart(otherDifficulty));
  }, [chart, onBuildChart, otherDifficulty]);

  const options = useMemo<Record<ChartDifficulty, Chart | null>>(
    () => ({
      [chart.difficulty]: chart,
      [otherDifficulty]: alternate,
    }) as Record<ChartDifficulty, Chart | null>,
    [chart, otherDifficulty, alternate],
  );

  const chosenChart = options[picked];

  const pushEffect = useCallback((lane: Lane, judgement: Judgement | null) => {
    effectIdRef.current += 1;
    effectsRef.current.push({
      id: effectIdRef.current,
      lane,
      judgement,
      at: performance.now(),
    });
  }, []);

  const updateProgress = useCallback(
    (songTime: number) => {
      const ratio = duration > 0 ? Math.min(1, Math.max(0, songTime / duration)) : 0;
      if (progressFillRef.current) progressFillRef.current.style.width = `${ratio * 100}%`;
      if (progressTimeRef.current) {
        progressTimeRef.current.textContent = formatClock(Math.max(0, songTime), true);
      }
    },
    [duration],
  );

  const finishGame = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || finishedRef.current) return;
    finishedRef.current = true;
    engine.finish();
    const snapshot = engine.snapshot();
    setHud(snapshot);
    setResult({
      snapshot,
      difficulty: sessionChartRef.current.difficulty,
      songName,
      duration,
      totalTiles: engine.total,
    });
    getAudio()?.pause();
    updateProgress(duration);
    setPhase("complete");
  }, [duration, getAudio, songName, updateProgress]);

  const beginPlaying = useCallback(() => {
    const audio = getAudio();
    if (audio) {
      audio.currentTime = 0;
      const played = audio.play();
      if (played && typeof played.catch === "function") {
        played.catch(() => {
          setError("The browser blocked audio playback. Press Resume to continue with sound.");
          setPhase("paused");
        });
      }
    }
    setPhase("playing");
  }, [getAudio]);

  const start = useCallback(
    (source: Chart) => {
      const audio = getAudio();
      if (audio) {
        audio.pause();
        audio.currentTime = 0;
      }
      sessionChartRef.current = source;
      setActiveDifficulty(source.difficulty);
      // Unlock the media element inside the Start gesture so playback at the
      // end of the countdown is not blocked by autoplay policy.
      if (audio) {
        const previousMuted = audio.muted;
        audio.muted = true;
        const warm = audio.play();
        audio.pause();
        audio.muted = previousMuted;
        if (warm && typeof warm.catch === "function") warm.catch(() => undefined);
        audio.currentTime = 0;
      }
      engineRef.current = new GameEngine(source, GAMEPLAY_CONFIG);
      effectsRef.current = [];
      finishedRef.current = false;
      pausedTimeRef.current = 0;
      setError(null);
      setResult(null);
      setHud(engineRef.current.snapshot());
      updateProgress(0);
      countdownStartRef.current = performance.now();
      setPhase("countdown");
    },
    [getAudio, updateProgress],
  );

  const pause = useCallback(() => {
    const engine = engineRef.current;
    const audio = getAudio();
    const at = audio ? audio.currentTime : engine?.songTime ?? 0;
    pausedTimeRef.current = at;
    setPausedAt(at);
    audio?.pause();
    setPhase("paused");
  }, [getAudio]);

  const resume = useCallback(() => {
    const audio = getAudio();
    setError(null);
    if (audio) {
      audio.currentTime = pausedTimeRef.current;
      const played = audio.play();
      if (played && typeof played.catch === "function") {
        played.catch(() => {
          setError("The browser blocked audio playback. Press Resume again to allow sound.");
        });
      }
    }
    setPhase("playing");
  }, [getAudio]);

  const restart = useCallback(() => {
    start(sessionChartRef.current);
  }, [start]);

  const exit = useCallback(() => {
    getAudio()?.pause();
    onExit();
  }, [getAudio, onExit]);

  const handleLane = useCallback(
    (lane: Lane) => {
      const engine = engineRef.current;
      const audio = getAudio();
      if (!engine || !audio || phaseRef.current !== "playing") return;
      pushEffect(lane, null);
      const press = engine.press(lane, audio.currentTime);
      if (press.missed.length > 0) {
        for (const tile of press.missed) pushEffect(tile.lane, "miss");
        setHud(engine.snapshot());
      }
      if (press.hit && press.judgement) {
        pushEffect(lane, press.judgement);
        setHud(engine.snapshot());
      }
    },
    [getAudio, pushEffect],
  );

  // Game loop. Runs only while counting in or playing, and is fully cancelled
  // when paused, completed or unmounted.
  useEffect(() => {
    if (phase !== "countdown" && phase !== "playing") return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let cancelled = false;
    let raf = 0;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const cssWidth = Math.max(1, rect.width);
      const cssHeight = Math.max(1, rect.height);
      canvas.width = Math.round(cssWidth * dpr);
      canvas.height = Math.round(cssHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      layoutRef.current = computeLayout(cssWidth, cssHeight, GAMEPLAY_CONFIG);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const tick = (now: number) => {
      if (cancelled) return;
      const engine = engineRef.current;
      const layout = layoutRef.current;
      if (!engine || !layout) {
        raf = requestAnimationFrame(tick);
        return;
      }

      const current = phaseRef.current;
      let songTime = engine.songTime;
      let countdown: number | null = null;

      if (current === "countdown") {
        const elapsed = now - countdownStartRef.current;
        if (countdownFinished(elapsed, GAMEPLAY_CONFIG.countdown)) {
          beginPlaying();
          return;
        }
        songTime = preRollSongTime(elapsed, GAMEPLAY_CONFIG.countdown);
        countdown = countdownNumber(elapsed, GAMEPLAY_CONFIG.countdown);
      } else if (current === "playing") {
        const audio = getAudio();
        songTime = audio ? audio.currentTime : engine.songTime;
        const missed = engine.advance(songTime);
        if (missed.length > 0) {
          for (const tile of missed) pushEffect(tile.lane, "miss");
          setHud(engine.snapshot());
        }
        updateProgress(songTime);
        if (songCompleted(songTime, duration, GAMEPLAY_CONFIG.completionTail)) {
          finishGame();
          return;
        }
      }

      const oldest = now - Math.max(
        GAMEPLAY_CONFIG.effects.judgementMs,
        GAMEPLAY_CONFIG.effects.laneFlashMs,
        GAMEPLAY_CONFIG.effects.missMs,
      );
      if (effectsRef.current.some((effect) => effect.at < oldest)) {
        effectsRef.current = effectsRef.current.filter((effect) => effect.at >= oldest);
      }

      drawGame(ctx, {
        engine,
        songTime,
        layout,
        now,
        effects: effectsRef.current,
        countdown,
        config: GAMEPLAY_CONFIG,
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [phase, beginPlaying, finishGame, getAudio, duration, pushEffect, updateProgress]);

  // Keyboard lane input.
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === "Escape") {
        event.preventDefault();
        pause();
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        pause();
        return;
      }
      const lane = laneForCode(event.code, GAMEPLAY_CONFIG);
      if (lane === null) return;
      event.preventDefault();
      handleLane(lane as Lane);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, handleLane, pause]);

  // Resume from the pause overlay with the keyboard.
  useEffect(() => {
    if (phase !== "paused") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" || event.code === "Enter") {
        event.preventDefault();
        resume();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [phase, resume]);

  // The audio element's own end event also completes the run.
  useEffect(() => {
    if (phase !== "playing") return;
    const audio = getAudio();
    if (!audio) return;
    const onEnded = () => finishGame();
    audio.addEventListener("ended", onEnded);
    return () => audio.removeEventListener("ended", onEnded);
  }, [phase, getAudio, finishGame]);

  if (phase === "ready") {
    return (
      <div className="game-view game-ready-view">
        <GameTopbar onExit={exit} label="Gameplay preview" />
        <div className="game-ready-card">
          <p className="game-eyebrow">Falling-tile preview</p>
          <h1 className="game-song-title">{songName}</h1>
          <p className="game-ready-copy muted">
            Four lanes, actual chart tiles, driven by the song clock. Hit each tile as it crosses the
            line.
          </p>

          <dl className="game-ready-meta">
            <div>
              <dt>Song</dt>
              <dd>{formatClock(duration)}</dd>
            </div>
            <div>
              <dt>Chart tiles</dt>
              <dd>{chosenChart ? chosenChart.events.length.toLocaleString() : "—"}</dd>
            </div>
            <div>
              <dt>Timing</dt>
              <dd>
                Perfect ±{Math.round(GAMEPLAY_CONFIG.perfectWindow * 1000)} ms · Good ±
                {Math.round(GAMEPLAY_CONFIG.goodWindow * 1000)} ms
              </dd>
            </div>
          </dl>

          <div className="game-difficulty" role="group" aria-label="Gameplay difficulty">
            {(["easy", "hard"] as ChartDifficulty[]).map((difficulty) => {
              const option = options[difficulty];
              const active = picked === difficulty;
              return (
                <button
                  key={difficulty}
                  type="button"
                  className={`game-difficulty-card difficulty-${difficulty}${active ? " is-active" : ""}`}
                  aria-pressed={active}
                  onClick={() => setPicked(difficulty)}
                  disabled={!option}
                >
                  <span className="game-difficulty-name">{DIFFICULTY_LABEL[difficulty]}</span>
                  <span className="game-difficulty-count">
                    {option ? `${option.events.length.toLocaleString()} tiles` : "Not available"}
                  </span>
                  <span className="game-difficulty-note">
                    {difficulty === chart.difficulty && option === chart
                      ? "Current chart"
                      : "Generated from the same analysis"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="game-controls-legend">
            <span className="legend-title">Lane controls</span>
            <div className="legend-lanes">
              {LANE_ORDER.map((lane) => (
                <span key={lane} className="legend-lane" style={{ borderColor: LANE_COLORS[lane] }}>
                  <span className="legend-key" style={{ color: LANE_COLORS[lane] }}>
                    {GAMEPLAY_CONFIG.lanes[lane].label}
                  </span>
                  <span className="legend-lane-name">{LANE_NAMES[lane].split(" · ")[0]}</span>
                </span>
              ))}
            </div>
            <p className="muted legend-hint">
              D F J K or the arrow keys. On touch screens, tap the four pads under the playfield.
              Esc pauses.
            </p>
          </div>

          {chosenChart && chosenChart.events.length === 0 ? (
            <p className="notice notice-warn">This chart has no tiles. Add events in the editor first.</p>
          ) : null}

          <div className="game-ready-actions">
            <button
              type="button"
              className="button button-primary game-start"
              onClick={() => chosenChart && start(chosenChart)}
              disabled={!chosenChart || chosenChart.events.length === 0}
            >
              Start · {GAMEPLAY_CONFIG.countdown}s countdown
            </button>
            <button type="button" className="button button-ghost" onClick={exit}>
              Back to editor
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (phase === "complete" && result) {
    const { snapshot } = result;
    return (
      <div className="game-view game-results-view">
        <GameTopbar onExit={exit} label="Results" />
        <div className="game-results-card">
          <p className="game-eyebrow">Chart complete</p>
          <div className="results-score-block">
            <span className="results-score">{snapshot.score.toLocaleString()}</span>
            <span className="results-score-label">points</span>
          </div>
          <div className="results-accuracy-block">
            <span className="results-accuracy">{formatPercent(snapshot.accuracy, 1)}</span>
            <span className="results-score-label">accuracy</span>
          </div>

          <div className="results-grid">
            <ResultStat label="Perfect" value={String(snapshot.counts.perfect)} tone="perfect" />
            <ResultStat label="Good" value={String(snapshot.counts.good)} tone="good" />
            <ResultStat label="Miss" value={String(snapshot.counts.miss)} tone="miss" />
            <ResultStat label="Max combo" value={`${snapshot.maxCombo}×`} />
            <ResultStat label="Difficulty" value={DIFFICULTY_LABEL[result.difficulty]} />
            <ResultStat label="Song" value={formatClock(result.duration)} />
            <ResultStat label="Chart events" value={String(result.totalTiles)} />
            <ResultStat label="Judged" value={`${snapshot.judged} / ${snapshot.total}`} />
          </div>

          <div className="game-ready-actions">
            <button type="button" className="button button-primary" onClick={restart}>
              Play again
            </button>
            <button type="button" className="button" onClick={exit}>
              Return to editor
            </button>
          </div>
          <p className="muted results-note">
            {result.songName} · {DIFFICULTY_LABEL[result.difficulty]} chart · scored from{" "}
            {result.totalTiles} real chart tiles.
          </p>
        </div>
      </div>
    );
  }

  const paused = phase === "paused";

  return (
    <div className={`game-view game-play-view${paused ? " is-paused" : ""}`}>
      <header className="game-hud">
        <div className="hud-block hud-song">
          <button type="button" className="game-exit" onClick={exit} title="Exit gameplay">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M15 5H6v14h9M10 12h11M18 8l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>Exit</span>
          </button>
          <div className="hud-song-text">
            <span className="hud-label">Now playing</span>
            <span className="hud-song-name">{songName}</span>
          </div>
          <span className={`difficulty-badge difficulty-${activeDifficulty}`}>
            {DIFFICULTY_LABEL[activeDifficulty]}
          </span>
        </div>

        <div className="hud-block hud-score">
          <span className="hud-label">Score</span>
          <span className="hud-value">{hud.score.toLocaleString()}</span>
        </div>
        <div className="hud-block">
          <span className="hud-label">Accuracy</span>
          <span className="hud-value">{formatPercent(hud.accuracy, 1)}</span>
        </div>
        <div className="hud-block">
          <span className="hud-label">Miss</span>
          <span className={`hud-value${hud.counts.miss > 0 ? " is-warn" : ""}`}>{hud.counts.miss}</span>
        </div>

        <div className="hud-actions">
          {paused ? (
            <button type="button" className="button button-primary button-small" onClick={resume}>
              Resume
            </button>
          ) : (
            <button type="button" className="button button-small" onClick={pause} disabled={phase === "countdown"}>
              Pause
            </button>
          )}
          <button type="button" className="button button-ghost button-small" onClick={restart}>
            Restart
          </button>
        </div>
      </header>

      <div className="game-progress" aria-hidden="true">
        <span ref={progressFillRef} className="game-progress-fill" />
      </div>

      <div className="game-stage">
        <canvas
          ref={canvasRef}
          className="game-canvas"
          role="img"
          aria-label="Four-lane falling tile playfield"
        />

        {hud.combo > 0 ? (
          <div className="combo-readout" aria-live="off">
            <span
              key={hud.combo}
              className={`combo-value${hud.combo >= 20 ? " is-hot" : ""}${hud.combo >= 50 ? " is-fire" : ""}`}
            >
              {hud.combo}
            </span>
            <span className="combo-label">combo</span>
          </div>
        ) : null}

        <div className="game-time mono">
          <span ref={progressTimeRef}>0:00.0</span>
          <span className="game-time-sep">/</span>
          <span>{formatClock(duration)}</span>
        </div>

        {error ? (
          <div className="notice notice-error game-notice" role="alert">
            <span>{error}</span>
          </div>
        ) : null}

        {paused ? (
          <div className="game-overlay" role="dialog" aria-modal="true" aria-label="Paused">
            <div className="game-overlay-card">
              <h2>Paused</h2>
              <p className="muted">
                Audio and tiles are frozen at <span className="mono">{formatClock(pausedAt, true)}</span>.
                Nothing is judged while paused.
              </p>
              <div className="game-overlay-actions">
                <button type="button" className="button button-primary" onClick={resume}>
                  Resume
                </button>
                <button type="button" className="button" onClick={restart}>
                  Restart
                </button>
                <button type="button" className="button button-ghost" onClick={exit}>
                  Exit to editor
                </button>
              </div>
              <p className="muted game-overlay-hint">Space or Enter resumes · Esc pauses</p>
            </div>
          </div>
        ) : null}
      </div>

      <div className="lane-pads" role="group" aria-label="Lane controls">
        {LANE_ORDER.map((lane) => (
          <button
            key={lane}
            type="button"
            className="lane-pad"
            style={{ ["--lane-color" as string]: LANE_COLORS[lane] }}
            onPointerDown={(event) => {
              event.preventDefault();
              handleLane(lane);
            }}
            onContextMenu={(event) => event.preventDefault()}
            aria-label={`Lane ${lane + 1} (${GAMEPLAY_CONFIG.lanes[lane].label})`}
          >
            <span className="lane-pad-key">{GAMEPLAY_CONFIG.lanes[lane].label}</span>
            <span className="lane-pad-name">{LANE_NAMES[lane].split(" · ")[1]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

function GameTopbar({ onExit, label }: { onExit: () => void; label: string }) {
  return (
    <header className="game-topbar">
      <button type="button" className="button button-ghost button-small" onClick={onExit}>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M15 5H6v14h9M10 12h11M18 8l4 4-4 4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Back to editor
      </button>
      <span className="game-mode-chip">{label}</span>
      <span className="game-topbar-brand">PANUGO · CHART LAB</span>
    </header>
  );
}

function ResultStat({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "perfect" | "good" | "miss";
}) {
  return (
    <div className={`result-stat${tone ? ` is-${tone}` : ""}`}>
      <span className="result-stat-label">{label}</span>
      <span className="result-stat-value">{value}</span>
    </div>
  );
}
