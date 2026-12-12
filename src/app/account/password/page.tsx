import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { currentUser } from "@/server/http";

export const dynamic = "force-dynamic";

export default async function ChangePasswordPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  return (
    <AuthShell title="Change password" subtitle={user.mustChangePassword ? "An administrator issued you a temporary password. Choose your own to continue." : "Choose a new password. You will be signed out everywhere."}>
      <AuthForm
        endpoint="/api/account/password"
        submit="Change password"
        fields={[
          { name: "current", label: "Current password", type: "password", autoComplete: "current-password" },
          { name: "next", label: "New password", type: "password", autoComplete: "new-password" },
          { name: "confirm", label: "Repeat new password", type: "password", autoComplete: "new-password" },
        ]}
      />
    </AuthShell>
  );
}
