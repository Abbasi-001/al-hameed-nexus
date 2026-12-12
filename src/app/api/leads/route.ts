import { mutation } from "@/server/http";
import { createLead } from "@/server/leads";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const l = await createLead(user, body);
    return { ok: true, redirect: `/dashboard/leads/${l.id}` };
  });
}