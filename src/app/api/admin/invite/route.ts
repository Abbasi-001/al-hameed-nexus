import { z } from "zod";
import { assertSameOrigin, route, requireUser } from "@/server/http";
import { inviteAdministrator } from "@/server/invitations";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const actor = await requireUser("users.manage"); // server-side permission check
    const { email } = z.object({ email: z.string().email() }).parse(await req.json());
    const inv = await inviteAdministrator(actor, email);
    // The raw token is shown once to the inviter; only its HMAC is stored.
    return { ok: true, expiresAt: inv.expiresAt, inviteLink: `/accept-invite?token=${inv.token}` };
  })();
}
