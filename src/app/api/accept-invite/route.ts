import { assertSameOrigin, clientInfo, route, setSessionCookie } from "@/server/http";
import { acceptInvitation } from "@/server/invitations";
import { login, TwoFactorRequired } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const info = await clientInfo();
    const body = await req.json();
    const user = await acceptInvitation(body, info.ip);
    try {
      const s = await login(user.username, String(body.password), info);
      await setSessionCookie(s.token, s.expiresAt);
    } catch (e) {
      if (e instanceof TwoFactorRequired) return { ok: true, redirect: `/login/verify?c=${encodeURIComponent(e.challengeId)}` };
      throw e;
    }
    return { ok: true, redirect: "/dashboard" };
  })();
}
