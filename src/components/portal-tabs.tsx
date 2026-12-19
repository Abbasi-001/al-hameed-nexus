import Link from "next/link";

export const PORTAL_TABS = [
  { id: "overview", label: "Overview", href: "/portal" },
  { id: "attendance", label: "Attendance", href: "/portal?tab=attendance" },
  { id: "salary", label: "Salary", href: "/portal?tab=salary" },
  { id: "chat", label: "Chat", href: "/portal?tab=chat" },
  { id: "profile", label: "Profile", href: "/portal?tab=profile" },
] as const;

export type PortalTab = (typeof PORTAL_TABS)[number]["id"];

export function parsePortalTab(v: string | undefined): PortalTab {
  return PORTAL_TABS.find((t) => t.id === v)?.id ?? "overview";
}

/** Plain links (no script): each tab is its own address, so it can be bookmarked and the back button works. */
export function PortalTabs({ active }: { active: PortalTab }) {
  return (
    <nav aria-label="Portal sections" className="rounded-xl border border-line bg-bg p-1">
      <ul className="grid grid-cols-2 gap-1 sm:grid-cols-5">
        {PORTAL_TABS.map((t) => (
          <li key={t.id}>
            <Link href={t.href} aria-current={active === t.id ? "page" : undefined} className={`block rounded-lg px-3 py-2 text-center text-sm font-medium transition ${active === t.id ? "bg-accent-ink text-white" : "text-muted hover:bg-bg-warm hover:text-ink"}`}>{t.label}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
