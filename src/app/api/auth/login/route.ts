import { z } from "zod";
import { NextResponse } from "next/server";
import { assertSameOrigin, clientInfo, route, setSessionCookie } from "@/server/http";
import { AuthError, login, TwoFactorRequired } from "@/server/auth";

export const dynamic = "force-dynamic";

const schema = z.object({ identifier: z.string().min(1).max(200), password: z.string().min(1).max(200) });

const STATUS_PAGE = { PENDING: "pending", REJECTED: "denied", SUSPENDED: "denied" } as const;

export async function POST(req: Request) {
  const handler = route(async () => {
    await assertSameOrigin();
    const { identifier, password } = schema.parse(await req.json());
    try {
      const { token, user, expiresAt } = await login(identifier, password, await clientInfo());
      await setSessionCookie(token, expiresAt);
      return { ok: true, role: user.role, redirect: user.mustChangePassword ? "/account/password" : user.role === "SUPER_ADMIN" ? "/dashboard" : "/portal" };
    } catch (e) {
      if (e instanceof TwoFactorRequired) return { ok: true, twoFactor: true, redirect: `/login/verify?c=${encodeURIComponent(e.challengeId)}` };
      // Correct password but the account is not active: send to a status screen (no session is created).
      if (e instanceof AuthError && e.code in STATUS_PAGE) return { ok: false, redirect: `/account-status?s=${STATUS_PAGE[e.code as keyof typeof STATUS_PAGE]}` };
      throw e;
    }
  });
  return (await handler()) satisfies NextResponse;
}
