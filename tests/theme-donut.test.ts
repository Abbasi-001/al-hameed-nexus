import { describe, expect, it } from "vitest";
import { donutArcs } from "@/lib/donut";
import { parseTheme, THEMES } from "@/lib/theme";

describe("donutArcs", () => {
  it("splits counts into percentages that start where the last one ended", () => {
    const [a, b, c] = donutArcs([2, 1, 1]);
    expect(a).toEqual({ len: 50, start: 0 });
    expect(b).toEqual({ len: 25, start: 50 });
    expect(c).toEqual({ len: 25, start: 75 });
  });

  it("gives empty arcs when there is no data, never NaN", () => {
    expect(donutArcs([0, 0, 0]).every((x) => x.len === 0 && x.start === 0)).toBe(true);
    expect(donutArcs([]).length).toBe(0);
  });

  it("treats negative and non-finite values as zero", () => {
    const arcs = donutArcs([3, -5, Number.NaN, Infinity]);
    expect(arcs[0]!.len).toBe(100);
    expect(arcs.slice(1).every((x) => x.len === 0)).toBe(true);
  });

  it("always adds up to a whole ring when there is data", () => {
    const total = donutArcs([7, 3, 11, 1]).reduce((n, x) => n + x.len, 0);
    expect(total).toBeCloseTo(100, 10);
  });
});

describe("parseTheme", () => {
  it("accepts every listed theme", () => {
    for (const t of THEMES) expect(parseTheme(t.id)).toBe(t.id);
  });

  it("falls back to light for anything else (missing, tampered or old cookie)", () => {
    for (const bad of [undefined, null, "", "neon", "DARK", "dark; x=1", "<script>"]) expect(parseTheme(bad)).toBe("light");
  });
});
