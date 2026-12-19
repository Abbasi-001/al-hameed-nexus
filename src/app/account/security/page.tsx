import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/server/http";
import { db } from "@/lib/db";
import { EmailForm, TwoFactorForm } from "@/components/account-security";
import { AvatarUpload } from "@/components/avatar-upload";
import { avatarVersion } from "@/components/avatar";
import { VerificationCard } from "@/components/verification-card";
import { myVerification } from "@/server/verification";
import { DataForm } from "@/components/data-form";
import { VerifiedBadge } from "@/components/verified-badge";
import { hasBlueTick } from "@/lib/verified";

export const dynamic = "force-dynamic";

export default async function AccountSecurityPage() {
  const me = await currentUser();
  if (!me) redirect("/login");
  if (me.mustChangePassword) redirect("/account/password");
  const u = await db.user.findUniqueOrThrow({ where: { id: me.id }, select: { username: true, email: true, emailVerifiedAt: true, twoFactorEnabled: true, avatarPath: true, verifiedAt: true, employeeOf: { select: { phone: true } } } });
  const verification = me.role === "SUPER_ADMIN" ? null : await myVerification(me);
  return (
    <div className="fade-in mx-auto max-w-xl space-y-6 p-6">
      <Link href={me.role === "SUPER_ADMIN" ? "/dashboard" : "/portal"} className="text-sm text-accent-ink">← Back</Link>
      <h1 className="text-2xl font-semibold tracking-tight">My profile &amp; security</h1>
      <p className="-mt-3 flex items-center gap-1.5 text-sm text-muted" data-testid="profile-name">{me.name}{hasBlueTick({ role: me.role, verifiedAt: u.verifiedAt }) && <VerifiedBadge size={16} />}</p>
      <section className="card p-5" aria-labelledby="avatar-h"><h2 id="avatar-h" className="mb-3 text-sm font-semibold">Profile picture</h2><AvatarUpload name={me.name} version={avatarVersion(u.avatarPath)} /></section>
      <section className="card p-5" aria-labelledby="details-h">
        <h2 id="details-h" className="mb-3 text-sm font-semibold">My details</h2>
        <DataForm endpoint="/api/account/profile" submit="Save details" fields={[
          { name: "name", label: "Full name", required: true, defaultValue: me.name },
          ...(me.role === "EMPLOYEE" ? [{ name: "phone", label: "Phone number", type: "tel" as const, defaultValue: u.employeeOf?.phone ?? "" }] : []),
        ]} />
        <p className="mt-3 text-xs text-muted">Username: <b>{u.username}</b> (cannot be changed)</p>
      </section>
      {verification && <section className="card p-5" aria-labelledby="verify-h"><h2 id="verify-h" className="mb-3 text-sm font-semibold">Verified tick</h2><VerificationCard state={verification} /></section>}
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Email address</h2><EmailForm email={u.email} verified={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Two-step sign-in</h2><TwoFactorForm enabled={u.twoFactorEnabled} canEnable={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-1 text-sm font-semibold">Password</h2><Link href="/account/password" className="text-sm font-medium text-accent-ink">Change password</Link></section>
    </div>
  );
}