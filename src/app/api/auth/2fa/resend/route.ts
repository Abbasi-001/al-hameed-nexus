import { z } from "zod";
import { assertSameOrigin, clientInfo, route } from "@/server/http";
import { resendLoginCode } from "@/server/auth-email";

export const dynamic = "force-dynamic";
const schema = z.object({ challengeId: z.string().min(10).max(40) });

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const { challengeId } = schema.parse(await req.json().catch(() => ({})));
    await resendLoginCode(challengeId, (await clientInfo()).ip);
    return { ok: true };
  })();
}