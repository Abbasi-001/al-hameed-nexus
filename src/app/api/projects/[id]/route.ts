import { mutation } from "@/server/http";
import { updateProject } from "@/server/projects";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await updateProject(user, id, body);
    return { ok: true };
  });
}
