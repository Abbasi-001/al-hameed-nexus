"use client";

import { useSyncExternalStore } from "react";
import { DEFAULT_THEME, parseTheme, THEME_COOKIE, THEMES, type ThemeId } from "@/lib/theme";

const EVENT = "nexus-theme-change";

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}
const current = (): ThemeId => parseTheme(document.documentElement.dataset.theme);

/** Small theme picker. Saves the choice in a cookie so every page (and the next visit) renders in it. */
export function ThemeSwitcher({ className = "" }: { className?: string }) {
  const theme = useSyncExternalStore(subscribe, current, () => DEFAULT_THEME);
  function choose(id: ThemeId) {
    document.documentElement.dataset.theme = id;
    document.cookie = `${THEME_COOKIE}=${id}; path=/; max-age=31536000; samesite=lax${location.protocol === "https:" ? "; secure" : ""}`;
    window.dispatchEvent(new Event(EVENT));
  }
  return (
    <label className={`flex items-center gap-2 text-xs text-muted ${className}`}>
      <span>Theme</span>
      <select value={theme} onChange={(e) => choose(parseTheme(e.target.value))} className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-white px-2 text-xs text-ink outline-none focus:border-accent">
        {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
    </label>
  );
}
