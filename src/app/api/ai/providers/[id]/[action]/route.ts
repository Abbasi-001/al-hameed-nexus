import { HttpError, mutation } from "@/server/http";
import { rotateKey, setDefaultProvider, testProvider } from "@/server/ai-providers";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: Request, ctx: { params: Promise<{ id: string; action: string }> }) {
  const { id, action } = await ctx.params;
  return mutation(req, async ({ user, body }) => {
    if (action === "test") return await testProvider(user, id);
    if (action === "default") {
      await setDefaultProvider(user, id);
      return { ok: true };
    }
    if (action === "key") {
      await rotateKey(user, id, String(body.apiKey ?? ""));
      return { ok: true };
    }
    throw new HttpError(404, "Unknown action");
  });
}
