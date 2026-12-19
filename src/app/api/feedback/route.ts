import { mutation, HttpError } from "@/server/http";
import { rateLimit } from "@/lib/ratelimit";
import { submitReport } from "@/server/feedback";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const rl = rateLimit(`feedback:${user.id}`, 10, 60 * 60_000);
    if (!rl.ok) throw new HttpError(429, "You have sent many reports in a short time. Please try again later.");
    const r = await submitReport(user, body);
    return { ok: true, id: r.id };
  });
}
