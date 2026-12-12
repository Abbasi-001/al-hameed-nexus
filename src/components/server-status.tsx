"use client";

import { useEffect, useState } from "react";
import { WifiOff } from "lucide-react";

/** Mandatory: clearly tell the user when the office server / database is unreachable. */
export function ServerStatus() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const r = await fetch("/api/health", { cache: "no-store" });
        if (alive) setDown(!r.ok);
      } catch {
        if (alive) setDown(true);
      }
    };
    check();
    const t = setInterval(check, 10_000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  if (!down) return null;
  return (
    <div role="alert" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-danger px-4 py-2 text-sm font-medium text-white">
      <WifiOff size={16} /> Server or database unavailable. Changes cannot be saved until the connection returns.
    </div>
  );
}
