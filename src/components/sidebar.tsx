"use client";

import { useEffect, useState } from "react";
import { Avatar } from "@/components/avatar";
import { VerifiedBadge } from "@/components/verified-badge";
import { ThemeSwitcher } from "@/components/theme-switcher";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { BadgeCheck, Briefcase, Database, HardHat, LayoutDashboard, LogOut, Users, ContactRound, Wallet, ListChecks, ClipboardList, FolderOpen, ArchiveRestore, Sparkles, Menu, X, ScrollText, Bell, Target, FileText, Boxes, Radio, Bot, Crosshair, CalendarCheck, Banknote, TrendingUp, MessagesSquare, Wrench } from "lucide-react";
import { cn } from "@/lib/cn";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/dashboard/clients", label: "Clients", icon: ContactRound },
  { href: "/dashboard/leads", label: "Leads", icon: Target },
  { href: "/dashboard/client-hunter", label: "Client Hunter", icon: Crosshair },
  { href: "/dashboard/quotations", label: "Quotations", icon: FileText },
  { href: "/dashboard/projects", label: "Projects", icon: HardHat },
  { href: "/dashboard/finance", label: "Finance", icon: Wallet },
  { href: "/dashboard/inventory", label: "Inventory", icon: Boxes },
  { href: "/dashboard/activity", label: "Site activity", icon: Radio },
  { href: "/dashboard/employees", label: "Employees", icon: Briefcase },
  { href: "/dashboard/attendance", label: "Attendance", icon: CalendarCheck },
  { href: "/dashboard/salary", label: "Salary", icon: Banknote },
  { href: "/dashboard/progress", label: "Progress & awards", icon: TrendingUp },
  { href: "/dashboard/chat", label: "Team chat", icon: MessagesSquare },
  { href: "/dashboard/changes", label: "Changes & reports", icon: Wrench },
  { href: "/dashboard/documents", label: "Documents", icon: FolderOpen },
  { href: "/dashboard/notifications", label: "Notifications", icon: Bell },
  { href: "/dashboard/tasks", label: "Tasks", icon: ListChecks },
  { href: "/dashboard/worksheets", label: "Worksheets", icon: ClipboardList },
  { href: "/dashboard/onboarding", label: "Onboarding", icon: BadgeCheck },
  { href: "/dashboard/approvals", label: "Registration approvals", icon: BadgeCheck },
  { href: "/dashboard/users", label: "User management", icon: Users },
  { href: "/dashboard/assistant", label: "AI Assistant", icon: Bot },
  { href: "/dashboard/ai", label: "AI providers", icon: Sparkles },
  { href: "/dashboard/backups", label: "Backups", icon: ArchiveRestore },
  { href: "/dashboard/database", label: "Database", icon: Database },
  { href: "/dashboard/audit", label: "Audit log", icon: ScrollText },
];

function NavLinks({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  return (
    <>
      {NAV.map(({ href, label, icon: Icon }) => {
        const active = href === "/dashboard" ? path === href : path.startsWith(href);
        return (
          <Link key={href} href={href} onClick={onNavigate} aria-current={active ? "page" : undefined} className={cn("flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition", active ? "bg-accent-soft font-medium text-accent-ink" : "text-muted hover:bg-bg-warm hover:text-ink")}>
            <Icon size={18} aria-hidden="true" /> {label}
          </Link>
        );
      })}
    </>
  );
}

export function Sidebar({ name, hasLogo, avatar, verified = false }: { name: string; hasLogo: boolean; avatar: string | null; verified?: boolean }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  async function signOut() {
    await fetch("/api/auth/logout", { method: "POST" });
    router.replace("/login");
    router.refresh();
  }
  return (
    <>
      {/* Phones: top bar + menu drawer */}
      <header className="glass sticky top-0 z-40 border-b border-line md:hidden print:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2"><img src="/brand/mark.png" alt="" width={28} height={28} className="h-7 w-7" /><p className="text-sm font-semibold tracking-[0.18em] text-accent-ink">Al-Hameed Nexus</p></div>
          <button type="button" onClick={() => setOpen((v) => !v)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} aria-controls="mobile-nav" className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-white">
            {open ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>
        {open && (
          <div id="mobile-nav" className="max-h-[calc(100dvh-4rem)] overflow-y-auto border-t border-line bg-white p-3">
            <nav aria-label="Main" className="flex flex-col gap-1"><NavLinks path={path} onNavigate={() => setOpen(false)} /></nav>
            <div className="mt-3 border-t border-line pt-3">
              <ThemeSwitcher className="px-2 pb-2" />
              <Link href="/account/security" className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-bg-warm" title="Account and profile picture"><Avatar name={name} version={avatar} size={32} /><span className="truncate text-sm font-medium">{name}</span>{verified && <VerifiedBadge size={15} />}</Link>
              <button onClick={signOut} className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2.5 text-sm text-muted hover:bg-bg-warm hover:text-ink"><LogOut size={16} /> Sign out</button>
            </div>
          </div>
        )}
      </header>

      <aside className="glass sticky top-0 flex h-dvh w-60 shrink-0 flex-col border-r border-line p-4 max-md:hidden print:hidden">
        {/* An administrator-uploaded logo wins; otherwise the official bundled logo (original proportions). */}
        <img src={hasLogo ? "/api/company/logo" : "/brand/logo.png"} alt="Al-Hameed Construction" width={176} height={48} className="mx-2 my-3 max-h-12 w-auto max-w-[11rem] self-start object-contain" />
        <p className="px-2 pb-2 text-sm font-semibold tracking-[0.18em] text-accent-ink">Al-Hameed Nexus</p>
        <nav aria-label="Main" className="mt-2 flex flex-1 flex-col gap-1 overflow-y-auto"><NavLinks path={path} /></nav>
        <div className="border-t border-line pt-3">
          <ThemeSwitcher className="px-2 pb-2" />
          <Link href="/account/security" className="flex items-center gap-2 rounded-xl px-2 py-1.5 hover:bg-bg-warm" title="Account and profile picture"><Avatar name={name} version={avatar} size={32} /><span className="truncate text-sm font-medium">{name}</span>{verified && <VerifiedBadge size={15} />}</Link>
          <button onClick={signOut} className="mt-1 flex w-full items-center gap-2 rounded-xl px-2 py-2 text-sm text-muted hover:bg-bg-warm hover:text-ink">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>
    </>
  );
}
