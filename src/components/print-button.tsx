"use client";

import { Printer } from "lucide-react";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-sm hover:bg-bg-warm print:hidden">
      <Printer size={16} /> Print / Save as PDF
    </button>
  );
}