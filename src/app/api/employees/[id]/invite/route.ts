import { mutation } from "@/server/http";
import { inviteEmployee } from "@/server/invitations";

export const dynamic = "force-dynamic";

/** Returns the one-time sign-up link. It is shown once to the administrator and never stored in plain text. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => {
    const r = await inviteEmployee(user, id);
    return { ok: true, link: `/accept-invite?token=${r.token}`, expiresAt: r.expiresAt };
  });
}
