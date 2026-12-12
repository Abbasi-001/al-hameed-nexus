import { mutation } from "@/server/http";
import { updateQuotation } from "@/server/quotations";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateQuotation(user, id, body);
    return { ok: true };
  });
}