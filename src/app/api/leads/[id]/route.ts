import { mutation } from "@/server/http";
import { updateLead } from "@/server/leads";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateLead(user, id, body);
    return { ok: true };
  });
}