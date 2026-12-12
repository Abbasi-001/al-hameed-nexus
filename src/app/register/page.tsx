import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { isInitialized } from "@/server/setup";
import { currentUser } from "@/server/http";

export const dynamic = "force-dynamic";

export default async function RegisterPage() {
  if (!(await isInitialized())) redirect("/setup");
  if (await currentUser()) redirect("/");
  return (
    <AuthShell title="Create employee account" subtitle="Your account stays pending until the administrator approves it.">
      <AuthForm
        endpoint="/api/auth/register"
        submit="Request account"
        fields={[
          { name: "name", label: "Full name", autoComplete: "name" },
          { name: "username", label: "Username", autoComplete: "username" },
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "phone", label: "Phone number", type: "tel", autoComplete: "tel" },
          { name: "jobRole", label: "Department / job role", hint: "e.g. AutoCAD 2D drawings, 3D modeling, Cost estimation, Accounts" },
          { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "12+ characters with upper, lower, digit and symbol" },
          { name: "confirmPassword", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]}
      />
      <p className="mt-4 text-center text-sm text-muted">Already approved? <Link href="/login" className="font-medium text-accent-ink">Sign in</Link></p>
    </AuthShell>
  );
}
