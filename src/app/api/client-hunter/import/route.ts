import { mutation } from "@/server/http";
import { importProspects } from "@/server/client-hunter";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await importProspects(user, body)) }));
}
