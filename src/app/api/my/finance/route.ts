import { mutation } from "@/server/http";
import { recordMyEntry } from "@/server/employee-finance";

export const dynamic = "force-dynamic";

/** Employee with the finance.enter.own grant submits a PENDING entry. Ownership comes from the session only. */
export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const r = await recordMyEntry(user, body);
    return { ok: true, duplicate: r.duplicate, txId: r.txId, redirect: "/portal/finance" };
  });
}