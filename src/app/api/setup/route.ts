import { assertSameOrigin, clientInfo, route, setSessionCookie } from "@/server/http";
import { initializeInstallation } from "@/server/setup";
import { login } from "@/server/auth";

export const dynamic = "force-dynamic";

/** One-shot. After the first Super Admin exists this endpoint answers 409 forever. */
export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const info = await clientInfo();
    const body = await req.json();
    const user = await initializeInstallation(body, info.ip);
    const session = await login(user.username, String(body.password), info);
    await setSessionCookie(session.token, session.expiresAt);
    return { ok: true, redirect: "/dashboard/onboarding" };
  })();
}
