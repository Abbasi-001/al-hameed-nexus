import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return (
    <AuthShell title="Forgot password" subtitle="Enter your registered email address and we will send you a reset link.">
      <AuthForm endpoint="/api/auth/forgot" submit="Send reset link" fields={[{ name: "email", label: "Email address", type: "email", autoComplete: "email" }]} successMessage="If that address is registered, a reset link has been sent. It is valid for 30 minutes." />
      <p className="mt-4 text-center text-sm text-muted"><Link href="/login" className="font-medium text-accent-ink">Back to sign in</Link></p>
    </AuthShell>
  );
}