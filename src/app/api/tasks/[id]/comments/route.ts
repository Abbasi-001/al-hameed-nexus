import { mutation } from "@/server/http";
import { addTaskComment } from "@/server/task-workflow";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    await addTaskComment(user, id, body);
    return { ok: true };
  });
}
