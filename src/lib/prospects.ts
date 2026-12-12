/** Pure helpers for the Client Hunter import: CSV parsing, header mapping, duplicate keys, quality score. */

export const MAX_PROSPECT_ROWS = 300;
export const MAX_PROSPECT_CHARS = 200_000;

export interface RawProspect { line: number; name: string; company: string; phone: string; email: string; city: string; interest: string; estimatedValue: string }

const ALIASES: Record<keyof Omit<RawProspect, "line">, string[]> = {
  name: ["name", "full name", "fullname", "contact", "contact name", "person"],
  company: ["company", "firm", "organisation", "organization", "business"],
  phone: ["phone", "mobile", "tel", "telephone", "whatsapp", "cell", "contact no", "number"],
  email: ["email", "e-mail", "mail"],
  city: ["city", "town", "location"],
  interest: ["interest", "requirement", "project", "need", "notes", "remarks"],
  estimatedValue: ["value", "budget", "estimated value", "estimatedvalue", "amount"],
};

/** RFC-4180 style parser: quoted cells, doubled quotes, embedded newlines. Delimiter (comma, tab or semicolon) is detected from the first line. */
export function parseDelimited(text: string): string[][] {
  return parseTable(text).rows;
}

function parseTable(text: string): { rows: string[][]; unclosedQuote: boolean } {
  const src = text.replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = [",", "\t", ";"].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0]![0];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; } else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim() !== "")) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== "")) rows.push(row);
  return { rows, unclosedQuote: quoted };
}

/** First row must be headers. Unknown columns are ignored; a `name` column is required. */
export function readProspects(text: string): { rows: RawProspect[]; error?: string; ignoredColumns: string[] } {
  const { rows: table, unclosedQuote } = parseTable(text);
  if (unclosedQuote) return { rows: [], error: "A quoted value is never closed (a \" without its pair). Fix that row and paste again", ignoredColumns: [] };
  if (table.length < 2) return { rows: [], error: "Paste a header row and at least one prospect", ignoredColumns: [] };
  const header = table[0]!.map((h) => h.trim().toLowerCase());
  const index = {} as Record<keyof Omit<RawProspect, "line">, number>;
  const used = new Set<number>();
  for (const key of Object.keys(ALIASES) as (keyof typeof ALIASES)[]) {
    const at = header.findIndex((h, i) => !used.has(i) && ALIASES[key].includes(h));
    index[key] = at;
    if (at >= 0) used.add(at);
  }
  if (index.name < 0) return { rows: [], error: 'The header row needs a "name" column', ignoredColumns: [] };
  const ignoredColumns = table[0]!.map((h, i) => (used.has(i) ? "" : h.trim())).filter(Boolean);
  const pick = (r: string[], k: keyof typeof ALIASES) => (index[k] >= 0 ? (r[index[k]] ?? "").trim() : "");
  const rows = table.slice(1).map((r, n) => ({
    line: n + 2, name: pick(r, "name"), company: pick(r, "company"), phone: pick(r, "phone"), email: pick(r, "email"),
    city: pick(r, "city"), interest: pick(r, "interest"), estimatedValue: pick(r, "estimatedValue").replace(/[,\s]/g, ""),
  }));
  return { rows, ignoredColumns };
}

/** Same person must collapse to the same key whatever the formatting: 0300-1234567, +92 300 1234567, 00923001234567. */
export function phoneKey(phone: string | null | undefined): string | null {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("0092")) d = d.slice(4);
  else if (d.startsWith("92") && d.length >= 12) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  return d.length >= 7 ? d : null;
}
export const emailKey = (e: string | null | undefined) => (e && e.includes("@") ? e.trim().toLowerCase() : null);
const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Name+company only counts as a duplicate when BOTH are present and equal (a bare name is too weak). */
export const nameKey = (name: string, company: string | null | undefined) => (company && norm(company) ? `${norm(name)}|${norm(company)}` : null);

/** Transparent completeness score 0-100 (how reachable and specific the prospect is), not a prediction of winning. */
type ScoreInput = { phone?: string | null; email?: string | null; company?: string | null; city?: string | null; interest?: string | null; estimatedValue?: string | null };

/** Points awarded per filled contact detail; the score is their sum (max 100). */
export function prospectScoreParts(p: ScoreInput): { label: string; points: number }[] {
  const parts = [
    { label: "phone", points: phoneKey(p.phone) ? 30 : 0 },
    { label: "email", points: emailKey(p.email) ? 20 : 0 },
    { label: "company", points: p.company ? 15 : 0 },
    { label: "city", points: p.city ? 10 : 0 },
    { label: "interest", points: p.interest ? 15 : 0 },
    { label: "value", points: p.estimatedValue ? 10 : 0 },
  ];
  return parts.filter((x) => x.points > 0);
}

export function prospectScore(p: ScoreInput): number {
  return prospectScoreParts(p).reduce((s, x) => s + x.points, 0);
}

/** Short human reason for a score, e.g. "phone +30, email +20" or "no phone, email, company, city, interest or value". */
export function prospectScoreWhy(p: ScoreInput): string {
  const parts = prospectScoreParts(p);
  return parts.length ? parts.map((x) => `${x.label} +${x.points}`).join(", ") : "no usable phone, email, company, city, interest or value";
}