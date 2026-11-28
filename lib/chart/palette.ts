import type { Lane } from "./types";

/** Shared lane colours so the timeline, stats and inspector always agree. */
export const LANE_COLORS: Record<Lane, string> = {
  0: "#5eead4",
  1: "#a78bfa",
  2: "#f2b544",
  3: "#f472b6",
};

export const LANE_NAMES: Record<Lane, string> = {
  0: "Lane 0 · left",
  1: "Lane 1 · left-inner",
  2: "Lane 2 · right-inner",
  3: "Lane 3 · right",
};
