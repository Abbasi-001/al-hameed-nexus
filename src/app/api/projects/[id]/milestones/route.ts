import { mutation } from "@/server/http";
import { addMilestone } from "@/server/projects";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await addMilestone(user, id, String(body.title ?? ""), Number(body.weight ?? 1));
    return { ok: true };
  });
}
