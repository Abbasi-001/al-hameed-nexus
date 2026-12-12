/**
 * CSV with spreadsheet-injection protection: cells that start with = + - @ (or tab/CR) are prefixed with
 * an apostrophe so Excel never executes them as formulas.
 */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : value instanceof Date ? value.toISOString() : String(value);
  // Exact numbers (including negatives) are data, not formulas; everything else is neutralised, also after a ; or tab that some locales treat as a separator.
  if (!/^-?\d+(\.\d+)?$/.test(s)) {
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    s = s.replace(/([;\t])(?=[=+\-@])/g, "$1'");
  }
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: unknown[][]): string {
  return "﻿" + [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
