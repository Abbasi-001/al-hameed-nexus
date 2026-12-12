import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";

export const dynamic = "force-dynamic";

export default async function AcceptInvitePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token) return <AuthShell title="Invitation" subtitle="This invitation link is incomplete."><p className="text-sm text-muted">Ask the administrator for a new link.</p></AuthShell>;
  return (
    <AuthShell title="Accept invitation" subtitle="Choose your own username and password. Credentials are never shared.">
      <AuthForm
        endpoint="/api/accept-invite"
        submit="Create my account"
        extra={{ token }}
        fields={[
          { name: "name", label: "Full name", autoComplete: "name" },
          { name: "username", label: "Username", autoComplete: "username" },
          { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "12+ characters with upper, lower, digit and symbol" },
          { name: "confirmPassword", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]}
      />
    </AuthShell>
  );
}
