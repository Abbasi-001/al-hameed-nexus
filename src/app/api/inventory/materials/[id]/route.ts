import { mutation } from "@/server/http";
import { updateMaterial } from "@/server/inventory";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateMaterial(user, id, body);
    return { ok: true };
  });
}