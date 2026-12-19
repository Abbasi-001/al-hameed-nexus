/**
 * Revenue vs expenses per month as plain SVG bars: no chart library and no browser script, so the dashboard stays light.
 * The numbers are also listed under the chart, so nothing depends on seeing colours.
 */
export interface CashflowPoint { month: string; income: number; expense: number }

const W = 960; // wide on purpose: the picture scales evenly, so text is never stretched
const H = 256;
const PAD = { l: 56, r: 8, t: 12, b: 28 };

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}
const short = (v: number) => (v >= 1_000_000 ? `${Math.round(v / 100_000) / 10}M` : v >= 1000 ? `${Math.round(v / 1000)}k` : String(Math.round(v * 100) / 100));
const pkr = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export function CashflowChart({ data }: { data: CashflowPoint[] }) {
  const top = Math.max(0, ...data.flatMap((d) => [d.income, d.expense]));
  const max = niceMax(top);
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const slot = plotW / Math.max(1, data.length);
  const bar = Math.max(4, Math.min(28, slot / 3));
  const y = (v: number) => PAD.t + plotH - (Math.max(0, v) / max) * plotH;
  const ticks = top <= 0 ? [0] : [0, 0.25, 0.5, 0.75, 1].map((f) => f * max); // nothing posted yet: one baseline, no made-up scale
  const summary = `Revenue and expenses by month: ${data.map((d) => `${d.month} revenue ${pkr.format(d.income)}, expenses ${pkr.format(d.expense)}`).join("; ")}`;
  return (
    <figure className="w-full" data-testid="cashflow-chart">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={summary}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="var(--color-line)" />
            <text x={PAD.l - 8} y={y(t) + 4} textAnchor="end" fontSize="12" fill="var(--color-muted)">{short(t)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const cx = PAD.l + slot * i + slot / 2;
          return (
            <g key={d.month}>
              <rect x={cx - bar - 2} y={y(d.income)} width={bar} height={Math.max(0, PAD.t + plotH - y(d.income))} rx="4" fill="var(--color-accent)"><title>{`${d.month} revenue: PKR ${pkr.format(d.income)}`}</title></rect>
              <rect x={cx + 2} y={y(d.expense)} width={bar} height={Math.max(0, PAD.t + plotH - y(d.expense))} rx="4" fill="var(--color-muted)" opacity="0.55"><title>{`${d.month} expenses: PKR ${pkr.format(d.expense)}`}</title></rect>
              <text x={cx} y={H - 8} textAnchor="middle" fontSize="12" fill="var(--color-muted)">{d.month}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-2 flex gap-4 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-accent" aria-hidden /> Revenue</span>
        <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm bg-muted opacity-60" aria-hidden /> Expenses</span>
      </figcaption>
    </figure>
  );
}
