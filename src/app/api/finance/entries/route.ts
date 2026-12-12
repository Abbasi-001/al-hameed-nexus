import { mutation } from "@/server/http";
import { recordQuickEntry } from "@/server/finance";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const { entry, duplicate } = await recordQuickEntry(user, body);
    // A repeated submit (same idempotency key) returns the original entry instead of posting twice.
    return { ok: true, duplicate, redirect: `/dashboard/finance/${entry.id}` };
  });
}
