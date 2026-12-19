export interface DonutArc {
  /** Length of the arc as a percentage of the full ring (0 to 100). */
  len: number;
  /** Where it starts, as a percentage of the ring, clockwise from the top. */
  start: number;
}

/** Turns counts into ring segments. Negative or non-finite values count as zero; an all-zero input gives empty arcs. */
export function donutArcs(values: number[]): DonutArc[] {
  const clean = values.map((v) => (Number.isFinite(v) && v > 0 ? v : 0));
  const total = clean.reduce((a, b) => a + b, 0);
  let start = 0;
  return clean.map((v) => {
    const len = total === 0 ? 0 : (v / total) * 100;
    const arc = { len, start };
    start += len;
    return arc;
  });
}
