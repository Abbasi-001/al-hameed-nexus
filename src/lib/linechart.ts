export interface LineGeometry {
  yMax: number;
  ticks: number[];
  /** One SVG "x,y x,y ..." string per series. */
  lines: string[];
  /** x position of each month label. */
  xs: number[];
  /** y position of every point, per series (for the markers). */
  ys: number[][];
}

/** Rounds the top of the scale up to 1, 2, 5, 10, 20, 50 ... so the grid lines fall on friendly numbers. */
export function niceStep(max: number, wanted = 4): number {
  const raw = Math.max(max, 1) / wanted;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  // Counts are whole numbers, so a grid line is never closer than 1.
  return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow);
}

/** Pure maths for the line chart: values in, SVG coordinates out. Negative and non-finite values count as zero. */
export function lineGeometry(series: number[][], w: number, h: number, pad: { l: number; r: number; t: number; b: number }): LineGeometry {
  const clean = series.map((s) => s.map((v) => (Number.isFinite(v) && v > 0 ? v : 0)));
  const max = Math.max(1, ...clean.flat());
  const step = niceStep(max);
  const yMax = Math.ceil(max / step) * step;
  const n = Math.max(1, ...clean.map((s) => s.length));
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;
  const x = (i: number) => pad.l + (n === 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const y = (v: number) => pad.t + innerH - (v / yMax) * innerH;
  const r = (v: number) => Math.round(v * 100) / 100;
  const ys = clean.map((s) => s.map((v) => r(y(v))));
  return {
    yMax,
    ticks: Array.from({ length: Math.round(yMax / step) + 1 }, (_, i) => i * step),
    lines: clean.map((s, k) => s.map((_, i) => `${r(x(i))},${ys[k]![i]}`).join(" ")),
    xs: Array.from({ length: n }, (_, i) => r(x(i))),
    ys,
  };
}
