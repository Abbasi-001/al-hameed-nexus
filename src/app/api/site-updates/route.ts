import { mutation } from "@/server/http";
import { postSiteUpdate } from "@/server/site-updates";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const u = await postSiteUpdate(user, body);
    return { ok: true, id: u.id };
  });
}