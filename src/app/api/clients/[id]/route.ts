import { mutation } from "@/server/http";
import { updateClient } from "@/server/clients";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateClient(user, id, body);
    return { ok: true };
  });
}
