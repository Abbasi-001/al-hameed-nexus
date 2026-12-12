import { mutation } from "@/server/http";
import { createTask } from "@/server/tasks";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const t = await createTask(user, body);
    return { ok: true, id: t.id, redirect: "/dashboard/tasks" };
  });
}
