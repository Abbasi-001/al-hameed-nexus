import { mutation } from "@/server/http";
import { createProject } from "@/server/projects";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const p = await createProject(user, body);
    return { ok: true, redirect: `/dashboard/projects/${p.id}` };
  });
}
