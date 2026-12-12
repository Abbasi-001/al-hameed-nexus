import { z } from "zod";
import { assertSameOrigin, clientInfo, route } from "@/server/http";
import { requestPasswordReset } from "@/server/auth-email";

export const dynamic = "force-dynamic";
const schema = z.object({ email: z.string().trim().min(3).max(200) });

/** Public. The answer is identical for registered and unregistered addresses. */
export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const { email } = schema.parse(await req.json().catch(() => ({})));
    await requestPasswordReset(email, (await clientInfo()).ip);
    return { ok: true, message: "If that address is registered, a reset link has been sent." };
  })();
}