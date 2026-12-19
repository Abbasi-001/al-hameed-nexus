import { donutArcs } from "@/lib/donut";

export interface DonutSlice {
  label: string;
  value: number;
  /** Any CSS colour, normally a theme variable such as var(--color-ok). */
  color: string;
}

const R = 15.9155; // circumference of exactly 100 so arc lengths read as percentages

/**
 * Circle (donut) chart drawn in plain SVG, so it needs no script and follows the active theme.
 * The numbers are always written out in the legend, so the meaning never depends on colour alone.
 */
export function DonutChart({ title, slices, centerValue, centerLabel }: { title: string; slices: DonutSlice[]; centerValue: string; centerLabel: string }) {
  const arcs = donutArcs(slices.map((s) => s.value));
  const total = slices.reduce((a, s) => a + (s.value > 0 ? s.value : 0), 0);
  const summary = total === 0 ? `${title}: no data yet` : `${title}: ${slices.map((s) => `${s.label} ${s.value}`).join(", ")}`;
  return (
    <figure className="flex flex-wrap items-center gap-5" data-testid="donut">
      <svg viewBox="0 0 42 42" className="h-32 w-32 shrink-0" role="img" aria-label={summary}>
        <circle cx="21" cy="21" r={R} fill="none" strokeWidth="5" style={{ stroke: "var(--color-line)" }} />
        {arcs.map((a, i) => (a.len > 0 ? (
          <circle key={slices[i]!.label} cx="21" cy="21" r={R} fill="none" strokeWidth="5" strokeDasharray={`${a.len} ${100 - a.len}`} strokeDashoffset={25 - a.start} style={{ stroke: slices[i]!.color }} />
        ) : null))}
        <text x="21" y="21.5" textAnchor="middle" fontSize="7" fontWeight="600" style={{ fill: "var(--color-ink)" }}>{centerValue}</text>
        <text x="21" y="27" textAnchor="middle" fontSize="3" style={{ fill: "var(--color-muted)" }}>{centerLabel}</text>
      </svg>
      <figcaption className="min-w-0 text-sm">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">{title}</p>
        <ul className="space-y-1.5">
          {slices.map((s) => (
            <li key={s.label} className="flex items-center gap-2">
              <span aria-hidden className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: s.color }} />
              <span>{s.label}</span>
              <span className="ml-auto pl-4 font-medium tabular-nums">{s.value}{total > 0 ? <span className="ml-1 text-xs font-normal text-muted">({Math.round((Math.max(s.value, 0) / total) * 100)}%)</span> : null}</span>
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}

export function AttendanceDonut({ title, present, absent, leave, waiting }: { title: string; present: number; absent: number; leave: number; waiting: number }) {
  const days = present + absent + leave + waiting;
  return (
    <DonutChart
      title={title}
      centerValue={days === 0 ? "—" : `${Math.round((present / days) * 100)}%`}
      centerLabel={days === 0 ? "no data" : "present"}
      slices={[
        { label: "Present", value: present, color: "var(--color-ok)" },
        { label: "Absent", value: absent, color: "var(--color-danger)" },
        { label: "Leave", value: leave, color: "var(--color-warn)" },
        { label: "Leave waiting", value: waiting, color: "var(--color-muted)" },
      ]}
    />
  );
}

export function SalaryDonut({ title, paid, total }: { title: string; paid: number; total: number }) {
  return (
    <DonutChart
      title={title}
      centerValue={`${paid}/${total}`}
      centerLabel="paid"
      slices={[
        { label: "Paid", value: paid, color: "var(--color-ok)" },
        { label: "Not yet paid", value: Math.max(total - paid, 0), color: "var(--color-muted)" },
      ]}
    />
  );
}
