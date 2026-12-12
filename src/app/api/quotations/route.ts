import { mutation } from "@/server/http";
import { createQuotation } from "@/server/quotations";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const q = await createQuotation(user, body);
    return { ok: true, redirect: `/dashboard/quotations/${q.id}` };
  });
}