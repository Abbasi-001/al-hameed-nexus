import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/http";
import { db } from "@/lib/db";
import { EmailForm, TwoFactorForm } from "@/components/account-security";

export const dynamic = "force-dynamic";

export default async function AccountSecurityPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  if (me.mustChangePassword) redirect("/account/password");
  const u = await db.user.findUniqueOrThrow({ where: { id: me.id }, select: { email: true, emailVerifiedAt: true, twoFactorEnabled: true } });
  return (
    <div className="fade-in mx-auto max-w-xl space-y-6 p-6">
      <Link href={me.role === "SUPER_ADMIN" ? "/dashboard" : "/portal"} className="text-sm text-accent-ink">← Back</Link>
      <h1 className="text-2xl font-semibold tracking-tight">Account security</h1>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Email address</h2><EmailForm email={u.email} verified={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Two-step sign-in</h2><TwoFactorForm enabled={u.twoFactorEnabled} canEnable={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-1 text-sm font-semibold">Password</h2><Link href="/account/password" className="text-sm font-medium text-accent-ink">Change password</Link></section>
    </div>
  );
}