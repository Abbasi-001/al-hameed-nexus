import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { ResendCode } from "@/components/resend-code";

export const dynamic = "force-dynamic";

export default async function VerifyPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  const { c } = await searchParams;
  if (!c) return <AuthShell title="Verification" subtitle="Start from the sign-in page."><Link href="/login" className="text-sm font-medium text-accent-ink">Sign in</Link></AuthShell>;
  return (
    <AuthShell title="Check your email" subtitle="We sent a 6-digit code to your registered address. It works once and expires in 10 minutes.">
      <AuthForm endpoint="/api/auth/2fa" submit="Verify and sign in" extra={{ challengeId: c }} fields={[{ name: "code", label: "6-digit code", autoComplete: "one-time-code", hint: "Digits only" }]} />
      <ResendCode challengeId={c} />
    </AuthShell>
  );
}