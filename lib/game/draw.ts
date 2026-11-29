import type { Lane } from "@/lib/chart/types";
import { LANE_COLORS } from "@/lib/chart/palette";
import type { GameplayConfig } from "./config";
import type { GameEngine } from "./engine";
import { tileLength, tileRect, type BoardLayout } from "./layout";
import type { GameEffect, GameTile, Judgement } from "./types";

const JUDGEMENT_COLORS: Record<Judgement, string> = {
  perfect: "#5eead4",
  good: "#7dd3fc",
  early: "#f2b544",
  late: "#fb923c",
  miss: "#f87171",
};

const JUDGEMENT_LABELS: Record<Judgement, string> = {
  perfect: "PERFECT",
  good: "GOOD",
  early: "EARLY",
  late: "LATE",
  miss: "MISS",
};

export interface DrawScene {
  engine: GameEngine;
  songTime: number;
  layout: BoardLayout;
  now: number;
  effects: GameEffect[];
  /** Countdown number while counting in, null while playing. */
  countdown: number | null;
  config: GameplayConfig;
}

function rgba(hex: string, alpha: number): string {
  const value = hex.replace("#", "");
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** Render one frame. Called from the game loop; no React involvement. */
export function drawGame(ctx: CanvasRenderingContext2D, scene: DrawScene): void {
  const { layout } = scene;
  ctx.clearRect(0, 0, layout.width, layout.height);
  drawBackground(ctx, layout);
  drawLaneBeds(ctx, scene);
  drawTiles(ctx, scene);
  drawFieldLines(ctx, layout);
  drawHitLine(ctx, layout);
  drawEffects(ctx, scene);
  if (scene.countdown !== null && scene.countdown > 0) {
    drawCountdown(ctx, layout, scene.countdown);
  }
}

function drawBackground(ctx: CanvasRenderingContext2D, layout: BoardLayout): void {
  const { width, height, hitLineY } = layout;
  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, "#0a0b16");
  background.addColorStop(0.55, "#0c0d1b");
  background.addColorStop(1, "#080910");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  // Soft aura around the judgement line so the field reads as one space.
  const aura = ctx.createRadialGradient(
    width / 2,
    hitLineY - height * 0.1,
    0,
    width / 2,
    hitLineY,
    height * 0.7,
  );
  aura.addColorStop(0, "rgba(94, 234, 212, 0.07)");
  aura.addColorStop(0.5, "rgba(99, 102, 241, 0.04)");
  aura.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = aura;
  ctx.fillRect(0, 0, width, height);
}

function drawLaneBeds(
  ctx: CanvasRenderingContext2D,
  scene: DrawScene,
): void {
  const { layout, config, effects, now } = scene;
  const { height, hitLineY, laneWidth } = layout;
  const lanes = config.lanes.length;

  for (let lane = 0; lane < lanes; lane++) {
    const x = lane * laneWidth;
    const color = LANE_COLORS[lane as Lane];

    ctx.fillStyle = lane % 2 === 0 ? "rgba(255,255,255,0.012)" : "rgba(255,255,255,0.003)";
    ctx.fillRect(x, 0, laneWidth, height);

    const bed = ctx.createLinearGradient(0, 0, 0, hitLineY);
    bed.addColorStop(0, rgba(color, 0));
    bed.addColorStop(0.72, rgba(color, 0.035));
    bed.addColorStop(1, rgba(color, 0.09));
    ctx.fillStyle = bed;
    ctx.fillRect(x, 0, laneWidth, hitLineY);

    // Beneath the line the lane falls away into the effects zone.
    const below = ctx.createLinearGradient(0, hitLineY, 0, height);
    below.addColorStop(0, rgba(color, 0.07));
    below.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = below;
    ctx.fillRect(x, hitLineY, laneWidth, height - hitLineY);
  }

  // Lane press glow rising from the hit line.
  for (const effect of effects) {
    if (effect.type !== "press" && effect.type !== "hit" && effect.type !== "hold") continue;
    const lifetime = effect.type === "press" ? config.effects.laneFlashMs : 320;
    const age = (now - effect.at) / lifetime;
    if (age < 0 || age > 1) continue;
    const color = LANE_COLORS[effect.lane];
    const x = effect.lane * laneWidth;
    const glow = ctx.createLinearGradient(0, hitLineY, 0, hitLineY - layout.fieldHeight * 0.55);
    glow.addColorStop(0, rgba(color, 0.22 * (1 - age)));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x, 0, laneWidth, hitLineY);
  }
}

function drawFieldLines(ctx: CanvasRenderingContext2D, layout: BoardLayout): void {
  const { width, height, laneWidth } = layout;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
  for (let lane = 1; lane < 4; lane++) {
    const x = Math.round(lane * laneWidth) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255, 255, 255, 0.035)";
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
  ctx.restore();
}

function drawHitLine(ctx: CanvasRenderingContext2D, layout: BoardLayout): void {
  const { width, hitLineY, laneWidth } = layout;
  ctx.save();
  ctx.shadowColor = "rgba(94, 234, 212, 0.45)";
  ctx.shadowBlur = 12;
  ctx.strokeStyle = "rgba(226, 246, 255, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, hitLineY);
  ctx.lineTo(width, hitLineY);
  ctx.stroke();
  ctx.restore();

  // Small bright ticks mark each lane at the line without shouting.
  for (let lane = 0; lane < 4; lane++) {
    const color = LANE_COLORS[lane as Lane];
    ctx.fillStyle = rgba(color, 0.75);
    ctx.fillRect(lane * laneWidth + laneWidth * 0.3, hitLineY - 1, laneWidth * 0.4, 2);
  }
}

function drawTiles(ctx: CanvasRenderingContext2D, scene: DrawScene): void {
  const { engine, songTime, layout, config } = scene;
  const tiles = engine.tilesBetween(
    songTime - config.timing.early - 0.08,
    songTime + config.fallDuration + 0.12,
  );
  for (const tile of tiles) {
    if (tile.judgement) continue;
    const length = tileLength(tile.kind, tile.holdDuration, layout);
    const rect = tileRect(
      tile.time,
      songTime,
      tile.lane,
      config.fallDuration,
      layout,
      length,
    );
    if (!rect.visible) continue;
    const fadeIn = clamp(rect.progress * 10, 0, 1);
    ctx.save();
    ctx.globalAlpha = fadeIn;
    if (tile.kind === "hold") drawHoldTile(ctx, tile, rect, layout);
    else drawTapTile(ctx, tile, rect);
    ctx.restore();
  }
}

function drawTapTile(
  ctx: CanvasRenderingContext2D,
  tile: GameTile,
  rect: { x: number; y: number; width: number; height: number; bottomY: number },
): void {
  const color = LANE_COLORS[tile.lane];
  const radius = Math.min(12, rect.width * 0.18);

  // Body: bright at the leading edge, deep at the tail.
  ctx.save();
  ctx.shadowColor = rgba(color, 0.55);
  ctx.shadowBlur = 16;
  const body = ctx.createLinearGradient(0, rect.y, 0, rect.bottomY);
  body.addColorStop(0, rgba(color, 0.42));
  body.addColorStop(0.55, rgba(color, 0.78));
  body.addColorStop(1, rgba(color, 0.98));
  ctx.fillStyle = body;
  roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fill();
  ctx.restore();

  // Inner rim + top highlight give the tile depth without distorting it.
  ctx.strokeStyle = rgba("#ffffff", 0.4);
  ctx.lineWidth = 1;
  roundedRect(ctx, rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2, radius);
  ctx.stroke();

  const gloss = ctx.createLinearGradient(rect.x, 0, rect.x + rect.width, 0);
  gloss.addColorStop(0, "rgba(255,255,255,0)");
  gloss.addColorStop(0.35, "rgba(255,255,255,0.22)");
  gloss.addColorStop(0.65, "rgba(255,255,255,0.05)");
  gloss.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = gloss;
  roundedRect(
    ctx,
    rect.x + rect.width * 0.08,
    rect.y + 4,
    rect.width * 0.84,
    Math.max(3, rect.height * 0.1),
    2,
  );
  ctx.fill();

  // Bright leading cap: the exact edge that must reach the line.
  ctx.fillStyle = rgba("#ffffff", 0.82);
  roundedRect(
    ctx,
    rect.x + rect.width * 0.12,
    rect.bottomY - Math.min(5, rect.height * 0.08) - 3,
    rect.width * 0.76,
    Math.min(5, Math.max(2, rect.height * 0.05)),
    2,
  );
  ctx.fill();
}

function drawHoldTile(
  ctx: CanvasRenderingContext2D,
  tile: GameTile,
  rect: { x: number; y: number; width: number; height: number; bottomY: number },
  layout: BoardLayout,
): void {
  const color = LANE_COLORS[tile.lane];
  const radius = Math.min(14, rect.width * 0.2);
  const completion = tile.holdActive ? clamp(tile.holdCompletion, 0, 1) : 0;

  // Full body: a dim rail showing how long the hold is.
  ctx.save();
  ctx.shadowColor = rgba(color, 0.5);
  ctx.shadowBlur = 18;
  const shell = ctx.createLinearGradient(0, rect.y, 0, rect.bottomY);
  shell.addColorStop(0, "rgba(12, 16, 26, 0.92)");
  shell.addColorStop(1, rgba(color, 0.32));
  ctx.fillStyle = shell;
  roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fill();
  ctx.restore();

  // The part of the body still above the hit line is what is left to hold.
  const remainingBottom = Math.min(rect.bottomY, layout.hitLineY);
  const consumedTop = Math.max(rect.y, layout.hitLineY);
  if (remainingBottom > rect.y) {
    const glow = ctx.createLinearGradient(0, rect.y, 0, remainingBottom);
    glow.addColorStop(0, rgba(color, 0.55));
    glow.addColorStop(1, rgba(color, 0.95));
    ctx.save();
    ctx.beginPath();
    roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, radius);
    ctx.clip();
    ctx.fillStyle = glow;
    ctx.fillRect(rect.x, rect.y, rect.width, remainingBottom - rect.y);
    if (tile.holdActive && consumedTop < rect.bottomY) {
      // Tail that already crossed the line glows while it is being held.
      const tail = ctx.createLinearGradient(0, consumedTop, 0, rect.bottomY);
      tail.addColorStop(0, rgba(color, 0.14));
      tail.addColorStop(1, rgba(color, 0.02));
      ctx.fillStyle = tail;
      ctx.fillRect(rect.x, consumedTop, rect.width, rect.bottomY - consumedTop);
    }
    ctx.restore();
  }

  ctx.strokeStyle = rgba("#ffffff", 0.5);
  ctx.lineWidth = 1;
  roundedRect(ctx, rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2, radius);
  ctx.stroke();

  // Progress rail: fills upward as the hold is maintained.
  const railX = rect.x + 4;
  const railWidth = 4;
  const railTop = rect.y + 6;
  const railBottom = rect.bottomY - 6;
  const railHeight = Math.max(4, railBottom - railTop);
  ctx.fillStyle = "rgba(255,255,255,0.16)";
  roundedRect(ctx, railX, railTop, railWidth, railHeight, 2);
  ctx.fill();
  if (completion > 0) {
    const filled = railHeight * completion;
    const fill = ctx.createLinearGradient(0, railBottom - filled, 0, railBottom);
    fill.addColorStop(0, "#e8fffb");
    fill.addColorStop(1, rgba(color, 0.9));
    ctx.fillStyle = fill;
    roundedRect(ctx, railX, railBottom - filled, railWidth, filled, 2);
    ctx.fill();
  }

  // Head band marks the exact press point of the hold.
  ctx.fillStyle = rgba("#ffffff", 0.85);
  roundedRect(
    ctx,
    rect.x + rect.width * 0.12,
    rect.bottomY - 8,
    rect.width * 0.76,
    4,
    2,
  );
  ctx.fill();

  if (tile.holdActive) {
    ctx.save();
    ctx.shadowColor = rgba(color, 0.9);
    ctx.shadowBlur = 22;
    ctx.strokeStyle = rgba(color, 0.85);
    ctx.lineWidth = 2;
    roundedRect(ctx, rect.x + 1, rect.y + 1, rect.width - 2, rect.height - 2, radius);
    ctx.stroke();
    ctx.restore();
  }
}

function drawEffects(ctx: CanvasRenderingContext2D, scene: DrawScene): void {
  const { effects, now, layout, config } = scene;
  const { hitLineY, laneWidth } = layout;

  for (const effect of effects) {
    const lifetime =
      effect.type === "miss"
        ? config.effects.missMs
        : effect.type === "hold"
          ? config.effects.holdMs
          : effect.type === "hit"
            ? config.effects.hitMs
            : config.effects.laneFlashMs;
    const age = (now - effect.at) / lifetime;
    if (age < 0 || age > 1) continue;
    const alpha = 1 - age;
    const centerX = effect.lane * laneWidth + laneWidth / 2;
    const color = effect.judgement ? JUDGEMENT_COLORS[effect.judgement] : "#e8ecf2";

    if (effect.type === "miss") {
      ctx.save();
      ctx.globalAlpha = alpha * 0.85;
      const wash = ctx.createLinearGradient(0, hitLineY - 26, 0, hitLineY + 46);
      wash.addColorStop(0, "rgba(248, 113, 113, 0)");
      wash.addColorStop(0.5, "rgba(248, 113, 113, 0.22)");
      wash.addColorStop(1, "rgba(248, 113, 113, 0)");
      ctx.fillStyle = wash;
      ctx.fillRect(effect.lane * laneWidth + 2, hitLineY - 26, laneWidth - 4, 72);
      ctx.restore();
    } else if (effect.type === "hit" || effect.type === "hold") {
      const spread = 1 + age * (effect.type === "hold" ? 1.5 : 1.1);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = rgba(color, 0.9);
      ctx.shadowColor = rgba(color, 0.8);
      ctx.shadowBlur = 18;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(
        centerX,
        hitLineY + 10,
        laneWidth * 0.34 * spread,
        (effect.type === "hold" ? 16 : 10) * spread,
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();
      ctx.restore();

      // Short upward light column where the tile was consumed.
      ctx.save();
      ctx.globalAlpha = alpha * 0.5;
      const column = ctx.createLinearGradient(0, hitLineY, 0, hitLineY - layout.tileHeight * 1.2);
      column.addColorStop(0, rgba(color, 0.5));
      column.addColorStop(1, rgba(color, 0));
      ctx.fillStyle = column;
      ctx.fillRect(centerX - laneWidth * 0.3, hitLineY - layout.tileHeight * 1.2, laneWidth * 0.6, layout.tileHeight * 1.2);
      ctx.restore();
    }
  }

  // Captions live under the line, where they cannot hide upcoming tiles.
  const latest = newestJudgement(effects, now, config);
  if (latest) {
    const lifetime =
      latest.judgement === "miss" ? config.effects.missMs : config.effects.judgementMs;
    const age = clamp((now - latest.at) / lifetime, 0, 1);
    if (age < 1) {
      const alpha = 1 - age;
      const color = JUDGEMENT_COLORS[latest.judgement as Judgement];
      const centerX = latest.lane * laneWidth + laneWidth / 2;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.font = "700 12px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.shadowColor = "rgba(0,0,0,0.6)";
      ctx.shadowBlur = 8;
      ctx.fillText(
        JUDGEMENT_LABELS[latest.judgement as Judgement],
        centerX,
        hitLineY + 62 + age * 8,
      );
      ctx.restore();
    }
  }
}

function newestJudgement(
  effects: GameEffect[],
  now: number,
  config: GameplayConfig,
): GameEffect | null {
  let latest: GameEffect | null = null;
  for (const effect of effects) {
    if (!effect.judgement) continue;
    if (latest === null || effect.at > latest.at) latest = effect;
  }
  if (!latest) return null;
  const lifetime =
    latest.judgement === "miss" ? config.effects.missMs : config.effects.judgementMs;
  if (now - latest.at > lifetime) return null;
  return latest;
}

function drawCountdown(
  ctx: CanvasRenderingContext2D,
  layout: BoardLayout,
  countdown: number,
): void {
  const centerX = layout.width / 2;
  const centerY = layout.height * 0.34;
  ctx.save();
  ctx.globalAlpha = 0.94;
  ctx.strokeStyle = "rgba(94, 234, 212, 0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(centerX, centerY, 48, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#e8ecf2";
  ctx.font = "700 56px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(countdown), centerX, centerY + 3);
  ctx.fillStyle = "rgba(232, 236, 242, 0.55)";
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.fillText("GET READY", centerX, centerY + 78);
  ctx.restore();
}
