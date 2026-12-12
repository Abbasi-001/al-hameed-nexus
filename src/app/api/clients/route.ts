import { mutation } from "@/server/http";
import { createClient } from "@/server/clients";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const c = await createClient(user, body);
    return { ok: true, redirect: `/dashboard/clients/${c.id}` };
  });
}
