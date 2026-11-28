export function formatClock(seconds: number, withTenths = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.floor(seconds);
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  const base = `${minutes}:${secs.toString().padStart(2, "0")}`;
  if (!withTenths) return base;
  const tenths = Math.floor((seconds - total) * 10);
  return `${base}.${tenths}`;
}

export function formatRulerTime(seconds: number): string {
  if (seconds >= 60) return formatClock(seconds);
  if (Math.abs(seconds - Math.round(seconds)) < 1e-6) return `${Math.round(seconds)}s`;
  return `${seconds.toFixed(1)}s`;
}

export function formatPercent(value: number, digits = 0): string {
  return `${(value * 100).toFixed(digits)}%`;
}
