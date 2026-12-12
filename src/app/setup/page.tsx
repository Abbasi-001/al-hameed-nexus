import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { AuthForm } from "@/components/auth-form";
import { isInitialized, setupKeyRequired } from "@/server/setup";

export const dynamic = "force-dynamic";

export default async function SetupPage() {
  if (await isInitialized()) redirect("/login"); // the wizard disappears for good after first run
  return (
    <AuthShell title="Initial Setup" subtitle="Create the first Super Administrator. This screen works only once.">
      <AuthForm
        endpoint="/api/setup"
        submit="Create administrator & continue"
        extra={{ companyName: "Al-Hameed Construction" }}
        fields={[
          ...(setupKeyRequired() ? [{ name: "setupKey", label: "Setup key", autoComplete: "off", hint: "From the installer output / the NEXUS_SETUP_TOKEN line in .env" }] : []),
          { name: "name", label: "Full name", autoComplete: "name" },
          { name: "username", label: "Username", autoComplete: "username", hint: "3–32 characters: letters, digits, . _ -" },
          { name: "email", label: "Email", type: "email", autoComplete: "email" },
          { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "12+ characters with upper, lower, digit and symbol" },
          { name: "confirmPassword", label: "Confirm password", type: "password", autoComplete: "new-password" },
        ]}
      />
    </AuthShell>
  );
}
