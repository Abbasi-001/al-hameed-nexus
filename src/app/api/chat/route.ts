import { assertSameOrigin, HttpError, requireUser, route } from "@/server/http";
import { rateLimit } from "@/lib/ratelimit";
import { CHAT_MAX_FILE, listMessages, parseThread, sendMessage } from "@/server/chat";

export const dynamic = "force-dynamic";

/** The latest messages. The page asks every few seconds while the chat is open. */
export async function GET(req: Request) {
  return route(async () => {
    const user = await requireUser();
    const thread = parseThread(new URL(req.url).searchParams.get("with"));
    return { ok: true, me: user.id, messages: await listMessages(user, undefined, thread) };
  })();
}

export async function POST(req: Request) {
  return route(async () => {
    await assertSameOrigin();
    const user = await requireUser();
    const rl = rateLimit(`chat:${user.id}`, 30, 60_000);
    if (!rl.ok) throw new HttpError(429, "You are sending too fast. Wait a moment.");
    const len = Number(req.headers.get("content-length"));
    if (!Number.isFinite(len) || len <= 0 || len > CHAT_MAX_FILE + 64 * 1024) throw new HttpError(413, "The file is larger than 4 MB");
    const form = await req.formData();
    const file = form.get("file");
    const body = form.get("body");
    const withUser = form.get("with");
    const message = await sendMessage(user, {
      body: typeof body === "string" ? body : "",
      file: file instanceof File && file.size > 0 ? { bytes: new Uint8Array(await file.arrayBuffer()), name: file.name } : null,
      thread: parseThread(typeof withUser === "string" ? withUser : null),
    });
    return { ok: true, message };
  })();
}
