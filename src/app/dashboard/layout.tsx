import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { Sidebar } from "@/components/sidebar";
import { ServerStatus } from "@/components/server-status";
import { currentUser } from "@/server/http";
import { can } from "@/lib/rbac";
import { getCompany } from "@/server/company";
import { avatarVersion } from "@/components/avatar";
import { hasBlueTick } from "@/lib/verified";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (!can(user.role, "dashboard.view")) redirect("/portal"); // enforced on the server, not by hiding buttons
  const me = await db.user.findUnique({ where: { id: user.id }, select: { avatarPath: true, verifiedAt: true } });
  const pending = can(user.role, "employees.manage") ? await db.user.count({ where: { role: "EMPLOYEE", status: "PENDING_APPROVAL" } }) : 0;
  return (
    <>
      <ServerStatus />
      <div className="flex max-md:flex-col">
        <Sidebar name={user.name} hasLogo={Boolean((await getCompany())?.logoPath)} avatar={avatarVersion(me?.avatarPath)} verified={hasBlueTick({ role: user.role, verifiedAt: me?.verifiedAt })} />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 p-5 pb-12 outline-none sm:p-8">
          {pending > 0 && (
            <Link href="/dashboard/approvals" className="mb-5 block rounded-xl border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-ink">
              {pending} employee registration{pending > 1 ? "s" : ""} waiting for your approval — review now
            </Link>
          )}
          {children}
        </main>
      </div>
    </>
  );
}
