import { HttpError, mutation } from "@/server/http";
import { decideReversal } from "@/server/reversals";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string; decision: string }> }) {
  const { id, decision } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    if (decision !== "approve" && decision !== "reject") throw new HttpError(404, "Unknown action");
    await decideReversal(user, id, decision === "approve" ? "APPROVE" : "REJECT", String(body.reason ?? ""));
    return { ok: true };
  });
}