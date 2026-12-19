import { lineGeometry } from "@/lib/linechart";

export interface LineChartSeries { key: string; label: string; values: number[] }

/** Colours picked to stay distinguishable on the light and the dark themes. */
const PALETTE = ["#f06422", "#2f7de1", "#2f9461", "#8b5cf6", "#d9a400", "#e0457b", "#0ea5a4", "#7c8794"];
const W = 640;
const H = 280;
const PAD = { l: 40, r: 16, t: 16, b: 34 };

const SHORT = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" });
const shortMonth = (m: string) => SHORT.format(new Date(`${m}-01T00:00:00Z`));

/**
 * Line graph in plain SVG (no script). Every employee is one line; the numbers are also written in a table under the
 * chart, so nothing depends on colour or on being able to see the picture.
 */
export function LineChart({ title, unit, months, series }: { title: string; unit: string; months: string[]; series: LineChartSeries[] }) {
  const g = lineGeometry(series.map((s) => s.values), W, H, PAD);
  const total = series.reduce((n, s) => n + s.values.reduce((a, b) => a + b, 0), 0);
  const summary = total === 0 ? `${title}: no data yet` : `${title}: ${series.map((s) => `${s.label} ${s.values.join(", ")}`).join("; ")} (${months.map(shortMonth).join(", ")})`;
  const color = (i: number) => PALETTE[i % PALETTE.length]!;
  return (
    <figure data-testid="line-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={summary}>
        {g.ticks.map((t) => {
          const y = PAD.t + (H - PAD.t - PAD.b) - (t / g.yMax) * (H - PAD.t - PAD.b);
          return (
            <g key={t}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y} y2={y} strokeWidth="1" style={{ stroke: "var(--color-line)" }} />
              <text x={PAD.l - 6} y={y + 3} textAnchor="end" fontSize="10" style={{ fill: "var(--color-muted)" }}>{t}</text>
            </g>
          );
        })}
        {months.map((m, i) => <text key={m} x={g.xs[i]} y={H - 12} textAnchor="middle" fontSize="11" style={{ fill: "var(--color-muted)" }}>{shortMonth(m)}</text>)}
        {total === 0 && <text x={W / 2} y={H / 2} textAnchor="middle" fontSize="13" style={{ fill: "var(--color-muted)" }}>No data for these months yet</text>}
        {series.map((s, k) => (
          <g key={s.key}>
            <polyline points={g.lines[k]} fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" style={{ stroke: color(k) }} />
            {s.values.map((v, i) => (
              <circle key={months[i]} cx={g.xs[i]} cy={g.ys[k]![i]} r="3.5" style={{ fill: color(k), stroke: "var(--color-bg)" }} strokeWidth="1.5">
                <title>{`${s.label}, ${shortMonth(months[i]!)}: ${v} ${unit}`}</title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="mt-3 space-y-3 text-sm">
        <ul className="flex flex-wrap gap-x-5 gap-y-1.5">
          {series.map((s, k) => (
            <li key={s.key} className="flex items-center gap-2">
              <span aria-hidden className="h-0.5 w-5 rounded" style={{ backgroundColor: color(k), height: 3 }} />
              <span>{s.label}</span>
              <span className="tabular-nums text-muted">{s.values.reduce((a, b) => a + b, 0)} {unit}</span>
            </li>
          ))}
        </ul>
        <details>
          <summary className="cursor-pointer text-xs font-medium text-accent-ink">Show the numbers</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line text-muted"><tr><th scope="col" className="p-2">Employee</th>{months.map((m) => <th key={m} scope="col" className="p-2">{shortMonth(m)}</th>)}</tr></thead>
              <tbody>{series.map((s) => <tr key={s.key} className="border-b border-line last:border-0"><th scope="row" className="p-2 font-medium">{s.label}</th>{s.values.map((v, i) => <td key={months[i]} className="p-2 tabular-nums">{v}</td>)}</tr>)}</tbody>
            </table>
          </div>
        </details>
      </figcaption>
    </figure>
  );
}
