/** A report as plain tabular data. Amounts are decimal strings (never floats) so every renderer stays exact. */
export type Cell = string | number | null;
export interface ReportTable {
  title: string;
  subtitle: string;
  headers: string[];
  rows: Cell[][];
  /** Column indexes holding money; right-aligned and formatted with thousands separators. */
  amountCols: number[];
  /** Row indexes shown in bold (totals). */
  boldRows: number[];
}

const AMOUNT = /^-?\d+(\.\d+)?$/;
export const isAmount = (v: Cell): v is string => typeof v === "string" && AMOUNT.test(v);

/** "1234567.5" -> "1,234,567.50" with string arithmetic only. */
export function formatAmount(v: string): string {
  const neg = v.startsWith("-");
  const [i = "0", f = ""] = (neg ? v.slice(1) : v).split(".");
  const frac = (f + "00").slice(0, Math.max(2, f.length));
  return `${neg ? "-" : ""}${i.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${frac}`;
}