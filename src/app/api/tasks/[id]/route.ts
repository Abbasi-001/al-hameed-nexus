import { mutation } from "@/server/http";
import { setTaskStatus } from "@/server/tasks";
import { editTask } from "@/server/task-workflow";

export const dynamic = "force-dynamic";

/** Status: admins and the assigned employee (ownership enforced in the service). Priority/deadline/reopen: admins only. */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    if (typeof body.status === "string") await setTaskStatus(user, id, body.status);
    else await editTask(user, id, body);
    return { ok: true };
  });
}
