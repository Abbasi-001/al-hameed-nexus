import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { isInitialized } from "@/server/setup";
import { currentUser } from "@/server/http";

export const dynamic = "force-dynamic";

export default async function LoginPage() {
  if (!(await isInitialized())) redirect("/setup");
  const signedIn = await currentUser();
  if (signedIn) redirect(signedIn.mustChangePassword ? "/account/password" : "/");
  return (
    <AuthShell title="Sign in" subtitle="Welcome back to Al-Hameed Nexus.">
      <AuthForm
        endpoint="/api/auth/login"
        submit="Sign in"
        fields={[
          { name: "identifier", label: "Username or email", autoComplete: "username" },
          { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
        ]}
      />
      <p className="mt-4 text-center text-sm"><Link href="/forgot-password" className="font-medium text-accent-ink">Forgot password?</Link></p>
      <p className="mt-2 text-center text-sm text-muted">New employee? <Link href="/register" className="font-medium text-accent-ink">Create employee account</Link></p>
    </AuthShell>
  );
}
