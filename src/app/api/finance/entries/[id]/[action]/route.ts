import { HttpError, mutation } from "@/server/http";
import { approveEntry, rejectEntry } from "@/server/ledger";
import { requestReversal } from "@/server/reversals";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    const reason = String(body.reason ?? "");
    if (action === "approve") await approveEntry(user, id);
    else if (action === "reject") await rejectEntry(user, id, reason);
    else if (action === "reverse") await requestReversal(user, id, reason); // asks for a reversal; a second user approves it
    else throw new HttpError(404, "Unknown action");
    return { ok: true };
  });
}