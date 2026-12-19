import type { ReactNode } from "react";
import { ThemeSwitcher } from "@/components/theme-switcher";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <main id="main" tabIndex={-1} className="outline-none grid min-h-dvh place-items-center px-4 py-10">
      <div className="fade-in w-full max-w-md">
        <div className="mb-8 text-center">
          {/* Official logo, original proportions (512x140). */}
          <img src="/brand/logo.png" alt="Al-Hameed Construction" width={256} height={70} className="mx-auto h-auto w-64 max-w-full" />
          <p className="mt-2 text-sm font-semibold tracking-[0.2em] text-accent-ink">Al-Hameed Nexus</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-1 text-sm text-muted">{subtitle}</p>
        </div>
        <div className="card glass p-6 sm:p-8">{children}</div>
        <p className="mt-6 text-center text-xs text-muted">Intelligent Construction Management</p>
        <div className="mt-3 flex justify-center"><ThemeSwitcher className="w-48" /></div>
      </div>
    </main>
  );
}
