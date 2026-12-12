import { mutation } from "@/server/http";
import { addProvider } from "@/server/ai-providers";

export const dynamic = "force-dynamic";

/** The API key is accepted here once, encrypted immediately, and never returned by any endpoint. */
export async function POST(req: Request) {
  return mutation(req, async ({ user, body }) => {
    const p = await addProvider(user, body);
    return { ok: true, id: p.id, redirect: "/dashboard/ai" };
  });
}
