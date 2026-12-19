"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";

/** The glass reveal is a separate chunk: it is downloaded only when the splash actually plays (once per browser session). */
const GlassIconReveal = dynamic(() => import("@/components/liquid-glass-logo-reveal").then((m) => m.GlassIconReveal), { ssr: false });

const SEEN_KEY = "nexus-splash-seen";
const PLAY_MS = 4300; // the reveal (~3.5 s) plus a short moment on the finished logo
const FADE_MS = 450;

/**
 * Company logo reveal when the app is opened. Plays once per browser session, never for automated browsers
 * or people who asked their system for reduced motion, and can always be skipped.
 */
export function StartupSplash({ companyName = "Al-Hameed Construction" }: { companyName?: string }) {
  const [phase, setPhase] = useState<"off" | "on" | "leaving">("off");

  useEffect(() => {
    let skip = false;
    try {
      skip = sessionStorage.getItem(SEEN_KEY) === "1" || navigator.webdriver || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      sessionStorage.setItem(SEEN_KEY, "1");
    } catch {
      skip = true; // storage blocked: do not risk replaying on every page
    }
    if (skip) return;
    const start = window.setTimeout(() => setPhase("on"), 0);
    const leave = window.setTimeout(() => setPhase("leaving"), PLAY_MS);
    const end = window.setTimeout(() => setPhase("off"), PLAY_MS + FADE_MS);
    return () => { window.clearTimeout(start); window.clearTimeout(leave); window.clearTimeout(end); };
  }, []);

  useEffect(() => {
    if (phase === "off") return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setPhase("off"); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  if (phase === "off") return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${companyName} is starting`}
      data-testid="startup-splash"
      className={`fixed inset-0 z-[200] flex flex-col items-center justify-center bg-white transition-opacity duration-500 ${phase === "leaving" ? "opacity-0" : "opacity-100"}`}
    >
      <GlassIconReveal
        logo="/brand/mark.png"
        label={`${companyName} logo`}
        look="light"
        background="#ffffff"
        originalColors
        logoScale={0.62}
        finalScale={1}
        loop={false}
        tuning={{ startZoom: 2.3 }}
        className="h-[62vh] min-h-[320px] w-full"
      />
      <p className="splash-title -mt-6 text-center text-xl font-semibold tracking-tight text-[#142137]">{companyName}</p>
      <p className="splash-title mt-1 text-center text-xs uppercase tracking-[0.3em] text-[#4D606E]">Nexus</p>
      <button type="button" onClick={() => setPhase("off")} className="absolute right-4 top-4 rounded-full border border-[#e8e6e2] bg-white px-4 py-1.5 text-sm text-[#4D606E] hover:bg-[#faf8f5]">
        Skip
      </button>
    </div>
  );
}
