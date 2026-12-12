import { mutation } from "@/server/http";
import { updateCompany } from "@/server/company";

export const dynamic = "force-dynamic";

export async function PUT(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, company: await updateCompany(user, body) }));
}
