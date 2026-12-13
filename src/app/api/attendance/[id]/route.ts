import { mutation } from "@/server/http";
import { decideLeave } from "@/server/attendance";

export const dynamic = "force-dynamic";

/** Approve or reject one leave request. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    const r = await decideLeave(user, id, body);
    return { ok: true, status: r.status, leaveDecision: r.leaveDecision };
  });
}
