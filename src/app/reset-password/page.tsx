import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";

export const dynamic = "force-dynamic";

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) return <AuthShell title="Reset password" subtitle="This link is incomplete."><p className="text-sm"><Link href="/forgot-password" className="font-medium text-accent-ink">Request a new reset link</Link></p></AuthShell>;
  return (
    <AuthShell title="Choose a new password" subtitle="You will be signed out everywhere and asked to sign in with the new password.">
      <AuthForm endpoint="/api/auth/reset" submit="Set new password" extra={{ token }} fields={[
        { name: "password", label: "New password", type: "password", autoComplete: "new-password" },
        { name: "confirm", label: "Repeat new password", type: "password", autoComplete: "new-password" },
      ]} />
    </AuthShell>
  );
}