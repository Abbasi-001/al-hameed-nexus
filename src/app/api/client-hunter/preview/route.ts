import { mutation } from "@/server/http";
import { previewProspects } from "@/server/client-hunter";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await previewProspects(user, body)) }));
}
