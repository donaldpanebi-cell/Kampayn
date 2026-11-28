import type { Lane } from "@/lib/chart/types";
import { LANE_COLORS } from "@/lib/chart/palette";
import type { GameplayConfig } from "./config";
import type { GameEngine } from "./engine";
import { tileRect, type BoardLayout } from "./layout";
import type { GameEffect, Judgement } from "./types";

const JUDGEMENT_COLORS: Record<Judgement, string> = {
  perfect: "#5eead4",
  good: "#f2b544",
  miss: "#f87171",
};

const JUDGEMENT_LABELS: Record<Judgement, string> = {
  perfect: "PERFECT",
  good: "GOOD",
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

function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
): void {
  const r = Math.min(radius, width / 2, height / 2);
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
  const { engine, songTime, layout, now, effects, countdown, config } = scene;
  const { width, height, laneWidth, hitLineY } = layout;
  const lanes = config.lanes.length;

  ctx.clearRect(0, 0, width, height);

  const background = ctx.createLinearGradient(0, 0, 0, height);
  background.addColorStop(0, "#080a0f");
  background.addColorStop(0.62, "#0b0e15");
  background.addColorStop(1, "#0e121a");
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, width, height);

  // Lane beds and separators.
  for (let lane = 0; lane < lanes; lane++) {
    const x = lane * laneWidth;
    ctx.fillStyle = lane % 2 === 0 ? "rgba(255,255,255,0.014)" : "rgba(255,255,255,0.004)";
    ctx.fillRect(x, 0, laneWidth, height);

    const color = LANE_COLORS[lane as Lane];
    const bed = ctx.createLinearGradient(0, hitLineY - layout.travel, 0, hitLineY);
    bed.addColorStop(0, rgba(color, 0));
    bed.addColorStop(1, rgba(color, 0.05));
    ctx.fillStyle = bed;
    ctx.fillRect(x, 0, laneWidth, hitLineY);
  }

  // Lane press glow at the bottom of each lane.
  for (const effect of effects) {
    if (effect.judgement !== null) continue;
    const age = (now - effect.at) / config.effects.laneFlashMs;
    if (age < 0 || age > 1) continue;
    const color = LANE_COLORS[effect.lane];
    const x = effect.lane * laneWidth;
    const glow = ctx.createLinearGradient(0, hitLineY, 0, Math.max(0, hitLineY - layout.travel * 0.7));
    glow.addColorStop(0, rgba(color, 0.34 * (1 - age)));
    glow.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(x, 0, laneWidth, hitLineY);
  }

  for (let lane = 1; lane < lanes; lane++) {
    const x = lane * laneWidth;
    ctx.strokeStyle = "rgba(255,255,255,0.09)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(255,255,255,0.09)";
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);

  // Hit line.
  const lineGradient = ctx.createLinearGradient(0, 0, width, 0);
  for (let lane = 0; lane < lanes; lane++) {
    lineGradient.addColorStop(lane / lanes, rgba(LANE_COLORS[lane as Lane], 0.85));
    lineGradient.addColorStop((lane + 1) / lanes, rgba(LANE_COLORS[lane as Lane], 0.85));
  }
  ctx.save();
  ctx.shadowColor = "rgba(94, 234, 212, 0.55)";
  ctx.shadowBlur = 18;
  ctx.strokeStyle = lineGradient;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, hitLineY);
  ctx.lineTo(width, hitLineY);
  ctx.stroke();
  ctx.restore();

  // Hit pads under the line.
  for (let lane = 0; lane < lanes; lane++) {
    const color = LANE_COLORS[lane as Lane];
    const x = lane * laneWidth;
    const padWidth = Math.min(58, laneWidth * 0.62);
    ctx.fillStyle = rgba(color, 0.1);
    roundedRect(ctx, x + (laneWidth - padWidth) / 2, hitLineY + 8, padWidth, 30, 6);
    ctx.fill();
    ctx.strokeStyle = rgba(color, 0.28);
    ctx.lineWidth = 1;
    roundedRect(ctx, x + (laneWidth - padWidth) / 2, hitLineY + 8, padWidth, 30, 6);
    ctx.stroke();
    ctx.fillStyle = rgba(color, 0.7);
    ctx.font = "600 12px monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(config.lanes[lane].label, x + laneWidth / 2, hitLineY + 23);
  }

  // Tiles in the visible window only.
  const tiles = engine.tilesBetween(songTime - 0.2, songTime + config.fallDuration + 0.1);
  for (const tile of tiles) {
    if (tile.judgement) continue;
    const rect = tileRect(tile.time, songTime, tile.lane, config.fallDuration, layout);
    if (!rect.visible) continue;
    const color = LANE_COLORS[tile.lane];
    const fadeIn = Math.min(1, rect.progress * 12);
    ctx.globalAlpha = fadeIn;
    ctx.save();
    ctx.shadowColor = rgba(color, 0.5);
    ctx.shadowBlur = 10;
    const fill = ctx.createLinearGradient(0, rect.y, 0, rect.y + rect.height);
    fill.addColorStop(0, rgba(color, 0.98));
    fill.addColorStop(1, rgba(color, 0.62));
    ctx.fillStyle = fill;
    roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 5);
    ctx.fill();
    ctx.restore();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = rgba("#ffffff", 0.55);
    ctx.lineWidth = 1;
    roundedRect(ctx, rect.x + 1.5, rect.y + 1.5, rect.width - 3, rect.height - 3, 4);
    ctx.stroke();
    ctx.fillStyle = rgba("#ffffff", 0.35);
    roundedRect(ctx, rect.x + rect.width * 0.18, rect.y + 2.5, rect.width * 0.64, 2, 1);
    ctx.fill();
  }

  // Judgement feedback.
  for (const effect of effects) {
    if (effect.judgement === null) continue;
    const lifetime =
      effect.judgement === "miss" ? config.effects.missMs : config.effects.judgementMs;
    const age = (now - effect.at) / lifetime;
    if (age < 0 || age > 1) continue;
    const alpha = 1 - age;
    const color = JUDGEMENT_COLORS[effect.judgement];
    const centerX = effect.lane * laneWidth + laneWidth / 2;
    const rise = age * 26;
    const y = hitLineY - layout.tileHeight - 22 - rise;

    if (effect.judgement === "miss") {
      ctx.save();
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = rgba(color, 0.8);
      ctx.lineWidth = 2;
      roundedRect(ctx, effect.lane * laneWidth + 6, hitLineY - 46, laneWidth - 12, 92, 8);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.shadowColor = rgba(color, 0.8);
      ctx.shadowBlur = 16;
      ctx.strokeStyle = rgba(color, 0.9);
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(centerX, hitLineY, laneWidth * 0.36, 9, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.font = "700 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(JUDGEMENT_LABELS[effect.judgement], centerX, y);
    ctx.restore();
  }

  if (countdown !== null && countdown > 0) {
    drawCountdown(ctx, layout, countdown);
  }
}

function drawCountdown(
  ctx: CanvasRenderingContext2D,
  layout: BoardLayout,
  countdown: number,
): void {
  const centerX = layout.width / 2;
  const centerY = layout.height * 0.4;
  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.strokeStyle = "rgba(94, 234, 212, 0.4)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(centerX, centerY, 46, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "#e8ecf2";
  ctx.font = "700 54px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(countdown), centerX, centerY + 3);
  ctx.fillStyle = "rgba(232, 236, 242, 0.55)";
  ctx.font = "600 11px system-ui, sans-serif";
  ctx.fillText("GET READY", centerX, centerY + 76);
  ctx.restore();
}
