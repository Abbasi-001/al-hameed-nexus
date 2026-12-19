import { db } from "@/lib/db";
import { stampPkt } from "@/lib/datetime";
import { requireUser } from "@/server/http";
import { InviteForm } from "@/components/invite-form";
import { ResetPasswordButton } from "@/components/reset-password-button";
import { VerifiedBadge } from "@/components/verified-badge";
import { hasBlueTick } from "@/lib/verified";

export const dynamic = "force-dynamic";

export default async function UsersPage() {
  const me = await requireUser("users.manage");
  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, username: true, email: true, role: true, status: true, lastLoginAt: true, verifiedAt: true },
  });
  return (
    <div className="fade-in mx-auto max-w-4xl space-y-8">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">User management</h1>
        <p className="text-sm text-muted">Up to two Super Administrators, each with their own credentials.</p>
      </header>
      <section className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line text-xs uppercase tracking-wide text-muted">
            <tr><th scope="col" className="p-4">Name</th><th scope="col" className="p-4">Username</th><th scope="col" className="p-4">Role</th><th scope="col" className="p-4">Status</th><th scope="col" className="p-4">Last sign-in</th><th scope="col" className="p-4">Password</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-b border-line last:border-0">
                <td className="p-4 font-medium"><span className="inline-flex items-center gap-1.5">{u.name}{hasBlueTick(u) && <VerifiedBadge size={15} />}</span><div className="text-xs font-normal text-muted">{u.email}</div></td>
                <td className="p-4">{u.username}</td>
                <td className="p-4">{u.role.replace("_", " ")}</td>
                <td className="p-4">{u.status}</td>
                <td className="p-4 text-muted">{u.lastLoginAt ? stampPkt(u.lastLoginAt) : "—"}</td>
                <td className="p-4">{u.id === me.id ? <a href="/account/security" className="text-xs font-medium text-accent-ink hover:underline">Account security</a> : u.status === "ACTIVE" ? <ResetPasswordButton userId={u.id} name={u.name} /> : <span className="text-xs text-muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <section className="card max-w-md p-5">
        <h2 className="mb-3 text-sm font-semibold">Invite second administrator</h2>
        <InviteForm />
      </section>
    </div>
  );
}
