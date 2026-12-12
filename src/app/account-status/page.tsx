import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";

export const dynamic = "force-dynamic";

const COPY: Record<string, { title: string; subtitle: string; body: string }> = {
  submitted: { title: "Registration received", subtitle: "Awaiting administrator approval.", body: "The administrator has been notified. You will be able to sign in as soon as your account is approved." },
  pending: { title: "Awaiting approval", subtitle: "Your account is not active yet.", body: "The administrator has not approved your registration yet. Please check again later." },
  denied: { title: "Access denied", subtitle: "This account cannot sign in.", body: "Your registration was not approved or your account has been deactivated. Contact the administrator." },
};

/** Static status screens. No session exists here, so nothing about the account is exposed. */
export default async function AccountStatusPage({ searchParams }: { searchParams: Promise<{ s?: string }> }) {
  const { s } = await searchParams;
  const c = COPY[s ?? ""] ?? COPY.pending!;
  return (
    <AuthShell title={c.title} subtitle={c.subtitle}>
      <p className="text-sm text-muted">{c.body}</p>
      <Link href="/login" className="mt-4 inline-block text-sm font-medium text-accent-ink">Back to sign in</Link>
    </AuthShell>
  );
}
