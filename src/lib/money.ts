/**
 * Money is handled as integer minor units (paisa) in memory — never floating point.
 * The database stores Decimal(18,2); we convert via strings only.
 */
export type Minor = bigint;

const DEC = /^-?\d+(\.\d{1,2})?$/;

export function toMinor(value: string | number): Minor {
  const s = typeof value === "number" ? value.toFixed(2) : value.trim();
  if (!DEC.test(s)) throw new Error(`Invalid money amount: ${String(value)}`);
  const neg = s.startsWith("-");
  const [whole = "0", frac = ""] = s.replace("-", "").split(".");
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, "0"));
  return neg ? -minor : minor;
}

export function toDecimalString(minor: Minor): string {
  const neg = minor < 0n;
  const abs = neg ? -minor : minor;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export function sumMinor(values: Minor[]): Minor {
  return values.reduce((a, b) => a + b, 0n);
}

export function formatMoney(minor: Minor, currency = "PKR"): string {
  const s = toDecimalString(minor);
  const [whole = "0", frac] = s.replace("-", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${minor < 0n ? "-" : ""}${currency} ${grouped}.${frac}`;
}
