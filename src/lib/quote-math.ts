import { toMinor, type Minor } from "@/lib/money";

/** Exact quotation arithmetic on integer paisa / thousandths — no floating point anywhere. */
const QTY = /^\d{1,9}(\.\d{1,3})?$/;
const PCT = /^\d{1,3}(\.\d{1,2})?$/;

/** Decimal(18,2) holds less than 10^16 whole units = 10^18 paisa. */
const MAX_MINOR = 10n ** 18n;

/** a / b rounded half-up for non-negative values. */
const divRound = (a: bigint, b: bigint): bigint => (a + b / 2n) / b;

export function parseQuantity(v: string): number {
  const s = v.trim();
  if (!QTY.test(s)) throw new Error("Quantity like 12 or 12.5 (up to 3 decimals)");
  const [w = "0", f = ""] = s.split(".");
  const milli = Number(w) * 1000 + Number(f.padEnd(3, "0"));
  if (milli <= 0 || milli > 2_000_000_000) throw new Error("Quantity must be greater than zero");
  return milli;
}

export function parseTaxBps(v: string): number {
  const s = v.trim() || "0";
  if (!PCT.test(s)) throw new Error("Tax like 17 or 17.5");
  const [w = "0", f = ""] = s.split(".");
  const bps = Number(w) * 100 + Number(f.padEnd(2, "0"));
  if (bps > 10_000) throw new Error("Tax cannot exceed 100%");
  return bps;
}

export const lineTotal = (qtyMilli: number, unitPrice: Minor): Minor => divRound(BigInt(qtyMilli) * unitPrice, 1000n);

export interface QuoteTotals { lines: Minor[]; subtotal: Minor; discount: Minor; taxAmount: Minor; total: Minor }

export function computeTotals(items: { qtyMilli: number; unitPrice: string }[], discount: string, taxBps: number): QuoteTotals {
  const lines = items.map((i) => lineTotal(i.qtyMilli, toMinor(i.unitPrice)));
  const subtotal = lines.reduce((a, b) => a + b, 0n);
  const disc = toMinor(discount || "0");
  if (disc < 0n) throw new Error("Discount cannot be negative");
  if (disc > subtotal) throw new Error("Discount cannot be more than the subtotal");
  const taxAmount = divRound((subtotal - disc) * BigInt(taxBps), 10_000n);
  const total = subtotal - disc + taxAmount;
  if ([...lines, subtotal, total].some((v) => v >= MAX_MINOR)) throw new Error("Amount is too large");
  return { lines, subtotal, discount: disc, taxAmount, total };
}