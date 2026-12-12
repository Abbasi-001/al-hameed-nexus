import { mutation } from "@/server/http";
import { recordMovement } from "@/server/inventory";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    await recordMovement(user, body);
    return { ok: true };
  });
}