import { Avatar } from "@/components/avatar";
import type { Winner } from "@/server/recognition";
import { VerifiedBadge } from "@/components/verified-badge";

const LONG = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
export const longMonth = (m: string) => LONG.format(new Date(`${m}-01T00:00:00Z`));

/** The Employee of the Month banner every employee (and administrator) sees. */
export function RecognitionCard({ winner }: { winner: Winner }) {
  return (
    <section className="card flex flex-wrap items-center gap-4 border-accent/40 bg-accent-soft p-5" aria-labelledby="eom-h" data-testid="employee-of-month">
      {winner.hasPhoto ? (
        <img src={`/api/recognition/photo?month=${winner.month}`} alt="" width={64} height={64} className="h-16 w-16 shrink-0 rounded-full border border-line object-cover" />
      ) : <Avatar name={winner.name} version={null} size={64} />}
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-widest text-accent-ink">Employee of the Month · {longMonth(winner.month)}</p>
        <h2 id="eom-h" className="mt-1 flex items-center gap-2 text-xl font-semibold tracking-tight">{winner.name}{winner.verified && <VerifiedBadge size={20} />}</h2>
        {winner.position && <p className="text-sm text-muted">{winner.position}</p>}
        {winner.note && <p className="mt-2 text-sm">{winner.note}</p>}
      </div>
    </section>
  );
}
