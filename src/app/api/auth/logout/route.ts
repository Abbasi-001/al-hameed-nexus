import { cookies } from "next/headers";
import { assertSameOrigin, clearSessionCookie, COOKIE, route } from "@/server/http";
import { logout } from "@/server/auth";

export const dynamic = "force-dynamic";

export async function POST() {
  return route(async () => {
    await assertSameOrigin();
    await logout((await cookies()).get(COOKIE)?.value);
    await clearSessionCookie();
    return { ok: true };
  })();
}
