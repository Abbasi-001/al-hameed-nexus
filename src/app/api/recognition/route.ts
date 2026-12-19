import { mutation } from "@/server/http";
import { chooseEmployeeOfMonth } from "@/server/recognition";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const w = await chooseEmployeeOfMonth(user, body);
    return { ok: true, month: w.month, name: w.name };
  });
}
