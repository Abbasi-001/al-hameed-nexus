import { mutation } from "@/server/http";
import { closeBooksThrough } from "@/server/company";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => ({ ok: true, ...(await closeBooksThrough(user, body)) }));
}