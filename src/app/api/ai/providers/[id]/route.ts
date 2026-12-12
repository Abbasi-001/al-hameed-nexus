import { mutation } from "@/server/http";
import { deleteProvider, updateProvider } from "@/server/ai-providers";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateProvider(user, id, body);
    return { ok: true };
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user }) => {
    await deleteProvider(user, id);
    return { ok: true };
  });
}
