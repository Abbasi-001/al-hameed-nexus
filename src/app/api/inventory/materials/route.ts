import { mutation } from "@/server/http";
import { createMaterial } from "@/server/inventory";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const m = await createMaterial(user, body);
    return { ok: true, redirect: `/dashboard/inventory/${m.id}` };
  });
}