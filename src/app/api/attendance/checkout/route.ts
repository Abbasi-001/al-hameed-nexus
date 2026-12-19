import { mutation } from "@/server/http";
import { checkOutMyDay } from "@/server/attendance";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user }) => {
    const r = await checkOutMyDay(user);
    return { ok: true, checkOutAt: r.checkOutAt?.toISOString() ?? null };
  });
}
