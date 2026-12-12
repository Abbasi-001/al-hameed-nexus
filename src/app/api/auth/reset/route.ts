import { assertSameOrigin, clientInfo, route } from "@/server/http";
import { resetPassword } from "@/server/auth-email";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    await resetPassword(await req.json().catch(() => ({})), (await clientInfo()).ip);
    return { ok: true, redirect: "/login" };
  })();
}