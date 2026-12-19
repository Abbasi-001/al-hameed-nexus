import { mutation } from "@/server/http";
import { decideVerification } from "@/server/verification";

export const dynamic = "force-dynamic";

/** Approve or reject one blue tick request. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    const r = await decideVerification(user, id, body);
    return { ok: true, approved: r.approved };
  });
}
