import { db } from "@/lib/db";
import type { SessionUser } from "@/server/auth";
import { DataForm } from "@/components/data-form";
import { AvatarUpload } from "@/components/avatar-upload";
import { avatarVersion } from "@/components/avatar";
import { EmailForm, TwoFactorForm } from "@/components/account-security";
import { VerificationCard } from "@/components/verification-card";
import { myVerification } from "@/server/verification";
import Link from "next/link";

/** The employee's "Profile" tab: everything about themselves in one place. */
export async function PortalProfile({ user }: { user: SessionUser }) {
  const u = await db.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { username: true, email: true, emailVerifiedAt: true, twoFactorEnabled: true, avatarPath: true, employeeOf: { select: { code: true, position: true, department: true, phone: true, joiningDate: true } } },
  });
  const verification = await myVerification(user);
  const e = u.employeeOf;
  const fact = (label: string, value: string | null | undefined) => (
    <div><dt className="text-xs text-muted">{label}</dt><dd className="text-sm font-medium">{value || "—"}</dd></div>
  );
  return (
    <div className="space-y-4" data-testid="profile-tab">
      <section className="card p-5" aria-labelledby="pf-pic"><h2 id="pf-pic" className="mb-3 text-sm font-semibold">Profile picture</h2><AvatarUpload name={user.name} version={avatarVersion(u.avatarPath)} /></section>
      <section className="card p-5" aria-labelledby="pf-me">
        <h2 id="pf-me" className="mb-3 text-sm font-semibold">My details</h2>
        <DataForm endpoint="/api/account/profile" submit="Save details" fields={[
          { name: "name", label: "Full name", required: true, defaultValue: user.name },
          { name: "phone", label: "Phone number", type: "tel", defaultValue: e?.phone ?? "", hint: "Digits, spaces, + ( ) and - only" },
        ]} />
        <dl className="mt-5 grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
          {fact("Username", u.username)}
          {fact("Employee code", e?.code)}
          {fact("Position", e?.position)}
          {fact("Department", e?.department)}
          {fact("Joined", e?.joiningDate ? e.joiningDate.toISOString().slice(0, 10) : null)}
        </dl>
        <p className="mt-3 text-xs text-muted">Position, department and code are set by the administrator.</p>
      </section>
      <section className="card p-5" aria-labelledby="pf-tick"><h2 id="pf-tick" className="mb-3 text-sm font-semibold">Verified tick</h2><VerificationCard state={verification} /></section>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Email address</h2><EmailForm email={u.email} verified={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-3 text-sm font-semibold">Two-step sign-in</h2><TwoFactorForm enabled={u.twoFactorEnabled} canEnable={Boolean(u.emailVerifiedAt)} /></section>
      <section className="card p-5"><h2 className="mb-1 text-sm font-semibold">Password</h2><Link href="/account/password" className="text-sm font-medium text-accent-ink">Change password</Link></section>
    </div>
  );
}
