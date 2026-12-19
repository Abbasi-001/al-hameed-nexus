import { mutation } from "@/server/http";
import { requestVerification } from "@/server/verification";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user }) => {
    const r = await requestVerification(user);
    return { ok: true, whatsappUrl: r.whatsappUrl };
  });
}
