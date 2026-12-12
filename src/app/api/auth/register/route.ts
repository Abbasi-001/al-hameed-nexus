import { assertSameOrigin, clientInfo, route } from "@/server/http";
import { registerEmployee } from "@/server/registrations";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    await registerEmployee(await req.json().catch(() => ({})), (await clientInfo()).ip);
    return { ok: true, redirect: "/account-status?s=submitted" };
  })();
}
