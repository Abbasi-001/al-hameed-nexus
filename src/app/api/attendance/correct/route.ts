import { mutation } from "@/server/http";
import { correctDay } from "@/server/attendance";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const r = await correctDay(user, body);
    return { ok: true, id: r.id };
  });
}
