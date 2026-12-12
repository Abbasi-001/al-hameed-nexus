import { z } from "zod";
import { assertSameOrigin, clientInfo, route, setSessionCookie } from "@/server/http";
import { verifyLoginCode } from "@/server/auth-email";

export const dynamic = "force-dynamic";
const schema = z.object({ challengeId: z.string().min(10).max(40), code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code") });

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const { challengeId, code } = schema.parse(await req.json().catch(() => ({})));
    const info = await clientInfo();
    const s = await verifyLoginCode(challengeId, code, info);
    await setSessionCookie(s.token, s.expiresAt);
    return { ok: true, redirect: s.user.mustChangePassword ? "/account/password" : s.user.role === "SUPER_ADMIN" ? "/dashboard" : "/portal" };
  })();
}