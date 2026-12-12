import { mutation } from "@/server/http";
import { inviteClient } from "@/server/invitations";

export const dynamic = "force-dynamic";

/** Returns the one-time sign-up link for the client portal. Shown once; only its hash is stored. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => {
    const r = await inviteClient(user, id);
    return { ok: true, link: `/accept-invite?token=${r.token}`, expiresAt: r.expiresAt };
  });
}
