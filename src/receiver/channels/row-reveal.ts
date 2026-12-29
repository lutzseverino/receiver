import type { Grid } from "../layout.ts";

/** A reveal frame, timed in milliseconds per cell-head row or per full wipe. */
export function rowReveal(
  {
    body: { top, bottom, left, width },
    cols,
    still,
  }: Pick<Grid, "body" | "cols" | "still">,
  now: number,
  start: number | null,
  ms: number,
  style: "cell" | "row",
) {
  if (start === null || still) return null;
  const elapsed = now - start;
  const height = bottom - top + 1;
  const cell = style === "cell";
  const duration = cell ? height * ms : ms;
  if (elapsed < 0 || elapsed >= duration) return null;

  const progress = elapsed / duration;
  const row = top + Math.floor(cell ? elapsed / ms : progress * (height + 1));
  const col = cell ? left + Math.floor(((elapsed % ms) / ms) * width) : 0;
  return {
    progress,
    pace: 16,
    mask: (c: number, r: number) =>
      r < top || r > bottom || r < row || (cell && r === row && c < col),
    head:
      row > bottom
        ? null
        : {
            col,
            row,
            text: "█".repeat(cell ? 1 : cols),
            brightness: cell ? 0.7 : 0.16,
          },
  };
}
