"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Step = {
  title: string;
  body: string;
  /** data-tour values; the first one that is on screen is highlighted. */
  targets: string[];
  /** Shown when the highlighted element is not on screen yet (it appears only after an earlier action). */
  waitNote?: string;
};

const STEPS: Step[] = [
  { title: "Welcome to Client Hunter", targets: [], body: "This short tour shows how to bring a prospect list into NEXUS, avoid duplicates and turn new prospects into Leads. It takes about a minute. Nothing is created while you read it." },
  { title: "1. Paste a list", targets: ["paste"], body: "Paste your prospects here. The first line holds the column names; a name column is required. Recognised columns: name, company, phone, email, city, interest, value (up to 300 rows)." },
  { title: "1. Or choose a CSV file", targets: ["file"], body: "Prefer a file? Choose a .csv, .tsv or .txt file (200 KB max). Its text is loaded into the box above so you can read it before checking." },
  { title: "2. Check for duplicates", targets: ["check"], body: "Check list compares every row with your existing clients and leads (same phone, same email, or same name + company) and with the other rows in your list. This step only reads; it never creates anything." },
  { title: "2. Read the result", targets: ["results", "how"], waitNote: "The result summary appears here after you press Check list.", body: "Each row is marked New, Already in NEXUS, Repeated in list or Invalid (with the reason). The line above the table counts each kind." },
  { title: "3. What the score means", targets: ["score", "how"], waitNote: "The Score column appears in the result table after Check list.", body: "The score (0 to 100) only shows how complete and reachable the contact details are (name, phone, email, company…). It does not predict who will buy, so use your own judgement." },
  { title: "4. Make Leads in one click", targets: ["import", "check"], waitNote: "After a check finds new prospects, a button “Import N new lead(s)” appears next to Check list.", body: "One click on Import creates only the New rows as Leads with source “Client Hunter import”. Duplicates and invalid rows are skipped. After importing, checking the same list again shows them as already in NEXUS." },
  { title: "5. View, search and manage Leads", targets: ["leads-link"], body: "Open Leads to see every lead. There you can search by name, company, phone, city or source, filter by status, open a lead to add follow-up notes, edit it, and convert it to a client when it is won." },
];

const stepAt = (n: number): Step => STEPS[n] ?? STEPS[0]!;
const keyFor = (userId: string) => `nexus.client-hunter-tour.v1.${userId}`;
type Rect = { top: number; left: number; width: number; height: number };

function findTarget(names: string[]): { el: HTMLElement | null; fallback: boolean } {
  for (let i = 0; i < names.length; i++) {
    const el = document.querySelector<HTMLElement>(`[data-tour="${names[i]}"]`);
    if (el && el.getClientRects().length > 0) return { el, fallback: i > 0 };
  }
  return { el: null, fallback: false };
}

/** First-visit walkthrough of Client Hunter. Remembers (per browser and user) that it was skipped or finished. */
export function HunterTour({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [fallback, setFallback] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const step = stepAt(i);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      try { if (!localStorage.getItem(keyFor(userId))) { setI(0); setOpen(true); } } catch { /* storage blocked: do not auto-open */ }
    });
    return () => cancelAnimationFrame(id);
  }, [userId]);

  const close = useCallback((how: "skipped" | "done") => {
    try { localStorage.setItem(keyFor(userId), how); } catch { /* ignore */ }
    setOpen(false);
  }, [userId]);

  const measure = useCallback(() => {
    const { el, fallback: fb } = findTarget(stepAt(i).targets);
    setFallback(fb);
    if (!el) { setRect(null); return; }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - 6, left: r.left - 6, width: r.width + 12, height: r.height + 12 });
  }, [i]);

  useEffect(() => {
    if (!open) return;
    const { el } = findTarget(stepAt(i).targets);
    el?.scrollIntoView({ block: "center", behavior: "auto" });
    const first = requestAnimationFrame(measure);
    const onMove = () => requestAnimationFrame(measure);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => { cancelAnimationFrame(first); window.removeEventListener("resize", onMove); window.removeEventListener("scroll", onMove, true); };
  }, [open, i, measure]);

  useEffect(() => {
    if (!open) return;
    boxRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close("skipped");
      else if (e.key === "ArrowRight" && i < STEPS.length - 1) setI(i + 1);
      else if (e.key === "ArrowLeft" && i > 0) setI(i - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, i, close]);

  const last = i === STEPS.length - 1;
  const vw = typeof window === "undefined" ? 1024 : window.innerWidth;
  const vh = typeof window === "undefined" ? 768 : window.innerHeight;
  const width = Math.min(380, vw - 24);
  let style: React.CSSProperties = { width, top: "50%", left: "50%", transform: "translate(-50%, -50%)" };
  if (rect) {
    const below = rect.top + rect.height + 12 + 230 < vh;
    const left = Math.max(12, Math.min(rect.left, vw - width - 12));
    style = { width, left, ...(below ? { top: rect.top + rect.height + 12 } : { bottom: Math.max(12, vh - rect.top + 12) }) };
  }

  return (
    <>
      <button type="button" onClick={() => { setI(0); setOpen(true); }} className="inline-flex h-9 items-center rounded-xl border border-line bg-white px-3 text-sm hover:bg-bg-warm">Show tutorial</button>
      {open && createPortal(
        <div className="fixed inset-0 z-50" data-testid="hunter-tour">
          <div className="absolute inset-0" aria-hidden="true" />
          {rect ? <div aria-hidden="true" className="pointer-events-none absolute rounded-xl border-2 border-accent transition-all" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height, boxShadow: "0 0 0 9999px rgba(20,33,55,0.55)" }} /> : <div aria-hidden="true" className="absolute inset-0 bg-[rgba(20,33,55,0.55)]" />}
          <div ref={boxRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="hunter-tour-title" className="absolute rounded-2xl bg-white p-4 text-sm shadow-xl outline-none" style={style}>
            <p className="text-xs text-muted">Step {i + 1} of {STEPS.length}</p>
            <h2 id="hunter-tour-title" className="mt-0.5 text-base font-semibold">{step.title}</h2>
            <p className="mt-2 text-muted">{step.body}</p>
            {fallback && step.waitNote && <p className="mt-2 rounded-lg bg-bg-warm px-3 py-2 text-xs">{step.waitNote}</p>}
            {!rect && step.targets.length > 0 && step.waitNote && <p className="mt-2 rounded-lg bg-bg-warm px-3 py-2 text-xs">{step.waitNote}</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {!last && <button type="button" onClick={() => close("skipped")} className="h-9 rounded-xl px-3 text-muted hover:text-ink">Skip</button>}
              <span className="flex-1" />
              {i > 0 && <button type="button" onClick={() => setI(i - 1)} className="h-9 rounded-xl border border-line bg-white px-3 hover:bg-bg-warm">Back</button>}
              {last
                ? <button type="button" onClick={() => close("done")} className="h-9 rounded-xl bg-accent-ink px-4 font-medium text-white">Finish tutorial</button>
                : <button type="button" onClick={() => setI(i + 1)} className="h-9 rounded-xl bg-accent-ink px-4 font-medium text-white">Next</button>}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
