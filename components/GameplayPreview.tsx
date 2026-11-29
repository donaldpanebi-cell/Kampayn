"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chart, ChartDifficulty, Lane } from "@/lib/chart/types";
import { formatClock, formatPercent } from "@/lib/format";
import { GAMEPLAY_CONFIG, laneForCode } from "@/lib/game/config";
import {
  countdownFinished,
  countdownNumber,
  preRollSongTime,
  songCompleted,
} from "@/lib/game/clock";
import { drawGame } from "@/lib/game/draw";
import { emptySnapshot, GameEngine } from "@/lib/game/engine";
import { buildHoldPlan, type HoldPlan } from "@/lib/game/holds";
import { findTileAt } from "@/lib/game/hit";
import {
  computeLayout,
  tileExitSeconds,
  tileLength,
  type BoardLayout,
} from "@/lib/game/layout";
import { PointerRegistry } from "@/lib/game/pointer";
import type { GameEffect, GameSnapshot, GameTile, Judgement } from "@/lib/game/types";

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
  const pointersRef = useRef(new PointerRegistry());
  const progressFillRef = useRef<HTMLSpanElement | null>(null);
  const progressTimeRef = useRef<HTMLSpanElement | null>(null);
  const progressLabelRef = useRef<string>("");

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  // Build the other difficulty once so the ready screen can show both counts.
  useEffect(() => {
    setAlternate(onBuildChart(otherDifficulty));
  }, [chart, onBuildChart, otherDifficulty]);

  const options = useMemo<Record<ChartDifficulty, Chart | null>>(
    () =>
      ({
        [chart.difficulty]: chart,
        [otherDifficulty]: alternate,
      }) as Record<ChartDifficulty, Chart | null>,
    [chart, otherDifficulty, alternate],
  );

  const chosenChart = options[picked];

  const holdCounts = useMemo<Record<ChartDifficulty, number | null>>(() => {
    const count = (option: Chart | null) =>
      option ? buildHoldPlan(option, GAMEPLAY_CONFIG).count : null;
    return {
      easy: count(options.easy),
      hard: count(options.hard),
    };
  }, [options]);

  const pushEffect = useCallback(
    (lane: Lane, type: GameEffect["type"], judgement: Judgement | null = null) => {
      effectIdRef.current += 1;
      effectsRef.current.push({
        id: effectIdRef.current,
        lane,
        type,
        judgement,
        at: performance.now(),
      });
    },
    [],
  );

  const updateProgress = useCallback(
    (songTime: number) => {
      const ratio = duration > 0 ? Math.min(1, Math.max(0, songTime / duration)) : 0;
      if (progressFillRef.current) progressFillRef.current.style.width = `${ratio * 100}%`;
      const label = formatClock(Math.max(0, songTime), true);
      // The clock only changes ten times a second; skip the DOM write otherwise.
      if (progressTimeRef.current && progressLabelRef.current !== label) {
        progressLabelRef.current = label;
        progressTimeRef.current.textContent = label;
      }
    },
    [duration],
  );

  /**
   * Tie the engine's miss window to the board geometry: a tile only expires
   * once its whole body has left the screen, exactly where the renderer stops
   * drawing it.
   */
  const applyExitDelay = useCallback(() => {
    const engine = engineRef.current;
    const layout = layoutRef.current;
    if (!engine || !layout) return;
    engine.setExitDelay((tile) =>
      tileExitSeconds(
        tileLength(tile.kind, tile.holdDuration, layout),
        layout,
        GAMEPLAY_CONFIG.fallDuration,
      ),
    );
  }, []);

  const finishGame = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || finishedRef.current) return;
    finishedRef.current = true;
    engine.finish();
    pointersRef.current.clear();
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
      const plan: HoldPlan = buildHoldPlan(source, GAMEPLAY_CONFIG);
      const engine = new GameEngine(source, GAMEPLAY_CONFIG, plan);
      engineRef.current = engine;
      applyExitDelay();
      effectsRef.current = [];
      pointersRef.current.clear();
      finishedRef.current = false;
      pausedTimeRef.current = 0;
      setError(null);
      setResult(null);
      setHud(engine.snapshot());
      updateProgress(0);
      countdownStartRef.current = performance.now();
      setPhase("countdown");
    },
    [applyExitDelay, getAudio, updateProgress],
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
    pointersRef.current.clear();
    onExit();
  }, [getAudio, onExit]);

  /** Shared reporting for a press result, so taps and holds stay consistent. */
  const reportPress = useCallback(
    (engine: GameEngine, result: ReturnType<GameEngine["pressTile"]>) => {
      for (const tile of result.missed) pushEffect(tile.lane, "miss", "miss");
      for (const tile of result.completed) {
        pushEffect(tile.lane, "hold", tile.judgement);
      }
      if (result.hit && result.judgement && result.tile) {
        pushEffect(
          result.tile.lane,
          result.holdStarted ? "press" : "hit",
          result.judgement,
        );
      }
      if (result.hit || result.missed.length > 0 || result.completed.length > 0) {
        setHud(engine.snapshot());
      }
    },
    [pushEffect],
  );

  /** Resolve a held tile once, whatever ended the contact. */
  const releaseHoldTile = useCallback(
    (tile: GameTile) => {
      const engine = engineRef.current;
      if (!engine) return;
      const audio = getAudio();
      const atTime = audio ? audio.currentTime : engine.songTime;
      const outcome = engine.release(tile, atTime);
      if (!outcome) return;
      if (outcome.completed) {
        pushEffect(tile.lane, "hold", outcome.judgement);
      } else if (outcome.judgement === "miss") {
        pushEffect(tile.lane, "miss", "miss");
      } else {
        // Letting go early keeps the press grade but has to read as a break.
        pushEffect(tile.lane, "break", null);
      }
      setHud(engine.snapshot());
    },
    [getAudio, pushEffect],
  );

  /**
   * End one contact. Safe to call more than once and from any event source
   * (pointerup, pointercancel, lostpointercapture, a window listener or a
   * session reset), so a finger can never leave a hold or a press registered.
   */
  const finishPointer = useCallback(
    (pointerId: number) => {
      const canvas = canvasRef.current;
      if (canvas && canvas.hasPointerCapture(pointerId)) {
        try {
          canvas.releasePointerCapture(pointerId);
        } catch {
          /* the capture is already gone */
        }
      }
      const press = pointersRef.current.end(pointerId);
      if (!press || press.mode !== "hold") return;
      releaseHoldTile(press.tile);
    },
    [releaseHoldTile],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      if (phaseRef.current !== "playing") return;
      // Every touch and pen contact presses; only the primary mouse button does.
      if (event.pointerType === "mouse" && event.button !== 0) return;
      // A second pointerdown for a finger that is already pressing is a
      // duplicate event, not a new input: one press per pointer until release.
      if (pointersRef.current.has(event.pointerId)) return;

      const engine = engineRef.current;
      const canvas = canvasRef.current;
      const layout = layoutRef.current;
      const audio = getAudio();
      if (!engine || !canvas || !layout || !audio) return;

      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const songTime = audio.currentTime;
      const tile = findTileAt(
        engine,
        layout,
        event.clientX - rect.left,
        event.clientY - rect.top,
        songTime,
        GAMEPLAY_CONFIG,
      );
      if (!tile) return;

      const result = engine.pressTile(tile, songTime);
      reportPress(engine, result);
      if (!result.hit || !result.tile) return;
      pointersRef.current.begin(
        event.pointerId,
        result.holdStarted ? "hold" : "tap",
        result.tile,
        songTime,
      );

      // Capture every press, not only holds: the matching pointerup then comes
      // back to this canvas even when the finger drifts over the HUD first.
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* the window-level listener still releases the pointer */
      }
    },
    [getAudio, reportPress],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLCanvasElement>) => {
      finishPointer(event.pointerId);
    },
    [finishPointer],
  );

  /** Optional desktop fallback: lane keys, only when nothing is being held. */
  const handleLane = useCallback(
    (lane: Lane) => {
      const engine = engineRef.current;
      const audio = getAudio();
      if (!engine || !audio || phaseRef.current !== "playing") return;
      const result = engine.press(lane, audio.currentTime);
      reportPress(engine, result);
    },
    [getAudio, reportPress],
  );

  // Game loop. Runs only while counting in or playing, and is fully cancelled
  // when paused, completed or unmounted.
  useEffect(() => {
    if (phase !== "countdown" && phase !== "playing") return;
        const canvas = canvasRef.current;
    // An opaque context skips per-frame alpha compositing with the page.
    const ctx = canvas?.getContext("2d", { alpha: false });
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
      applyExitDelay();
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
        const { missed, completed } = engine.tick(songTime);
        if (missed.length > 0) {
          for (const tile of missed) pushEffect(tile.lane, "miss", "miss");
        }
        if (completed.length > 0) {
          for (const tile of completed) pushEffect(tile.lane, "hold", tile.judgement);
        }
        if (missed.length > 0 || completed.length > 0) setHud(engine.snapshot());
        updateProgress(songTime);
        if (songCompleted(songTime, duration, GAMEPLAY_CONFIG.completionTail)) {
          finishGame();
          return;
        }
      }

      const oldest =
        now -
        Math.max(
          GAMEPLAY_CONFIG.effects.judgementMs,
          GAMEPLAY_CONFIG.effects.hitMs,
          GAMEPLAY_CONFIG.effects.laneFlashMs,
          GAMEPLAY_CONFIG.effects.missMs,
          GAMEPLAY_CONFIG.effects.holdMs,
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
  }, [
    phase,
    beginPlaying,
    finishGame,
    getAudio,
    duration,
    pushEffect,
    updateProgress,
    applyExitDelay,
  ]);

  // Keyboard fallback + pause shortcut. No key labels are shown in the HUD.
  useEffect(() => {
    if (phase !== "playing") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (event.code === "Escape" || event.code === "Space") {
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

  // Contacts can end anywhere: the browser may cancel a pointer, capture may be
  // lost mid-hold, or the finger may lift over the HUD. Listening on the window
  // guarantees the release is handled, and contacts that vanish with the tab
  // are swept instead of leaving a hold active.
  useEffect(() => {
    if (phase !== "playing" && phase !== "paused") return;
    const sweep = () => {
      for (const pointerId of pointersRef.current.ids()) finishPointer(pointerId);
    };
    const onRelease = (event: PointerEvent) => finishPointer(event.pointerId);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") sweep();
    };
    window.addEventListener("pointerup", onRelease, true);
    window.addEventListener("pointercancel", onRelease, true);
    window.addEventListener("blur", sweep);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerup", onRelease, true);
      window.removeEventListener("pointercancel", onRelease, true);
      window.removeEventListener("blur", sweep);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [phase, finishPointer]);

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
          <p className="game-eyebrow">Falling-tile playfield</p>
          <h1 className="game-song-title">{songName}</h1>
          <p className="game-ready-copy muted">
            Tap the tiles themselves as they reach the line — you can still hit one until it has
            left the screen. Long glowing tiles are holds: keep your finger down while the lit part
            drains.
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
              <dt>Hold tiles</dt>
              <dd>{chosenChart ? (holdCounts[picked] ?? 0) : "—"}</dd>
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
                    {option
                      ? `${option.events.length.toLocaleString()} tiles · ${holdCounts[difficulty] ?? 0} holds`
                      : "Not available"}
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

          <div className="game-how-to">
            <div className="game-how-item">
              <span className="game-how-title">Tap the tile</span>
              <span className="muted">
                Touch or click anywhere inside a falling tile. No pads, no lane keys.
              </span>
            </div>
            <div className="game-how-item">
              <span className="game-how-title">Hold the long tile</span>
              <span className="muted">
                The lit part of the tile drains as you hold and a bright band marks the progress.
                Letting go early breaks the hold and keeps only part of the points.
              </span>
            </div>
            <div className="game-how-item">
              <span className="game-how-title">Timing</span>
              <span className="muted">
                Perfect ±{Math.round(GAMEPLAY_CONFIG.timing.perfect * 1000)} ms · Good ±
                {Math.round(GAMEPLAY_CONFIG.timing.good * 1000)} ms · early taps up to{" "}
                {Math.round(GAMEPLAY_CONFIG.timing.early * 1000)} ms before the line score less.
              </span>
            </div>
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
            <ResultStat
              label="Early"
              value={String(snapshot.counts.early)}
              tone={snapshot.counts.early > 0 ? "good" : undefined}
            />
            <ResultStat
              label="Late"
              value={String(snapshot.counts.late)}
              tone={snapshot.counts.late > 0 ? "good" : undefined}
            />
            <ResultStat label="Miss" value={String(snapshot.counts.miss)} tone="miss" />
            <ResultStat label="Max combo" value={`${snapshot.maxCombo}×`} />
            <ResultStat
              label="Holds"
              value={`${snapshot.holdsCompleted}/${snapshot.holds}`}
            />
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
            {result.totalTiles} real chart tiles ({snapshot.holds} holds).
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
            <span className="hud-song-name">{songName}</span>
            <span className="hud-label">Tap the tiles</span>
          </div>
          <span className={`difficulty-badge difficulty-${activeDifficulty}`}>
            {DIFFICULTY_LABEL[activeDifficulty]}
          </span>
        </div>

        <div className="hud-block">
          <span className="hud-label">Score</span>
          <span className="hud-value">{hud.score.toLocaleString()}</span>
        </div>
        <div className="hud-block">
          <span className="hud-label">Acc</span>
          <span className="hud-value">{formatPercent(hud.accuracy, 1)}</span>
        </div>
        <div className="hud-block hud-block-miss">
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
          aria-label="Four-lane playfield. Tap the falling tiles; hold the long glowing tiles."
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onLostPointerCapture={handlePointerUp}
          onContextMenu={(event) => event.preventDefault()}
        />

        {hud.combo > 1 ? (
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
                Audio, tiles and hold progress are frozen at{" "}
                <span className="mono">{formatClock(pausedAt, true)}</span>. Nothing is judged while
                paused.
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
              <p className="muted game-overlay-hint">Space or Enter resumes</p>
            </div>
          </div>
        ) : null}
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
