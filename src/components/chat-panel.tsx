"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { VerifiedBadge } from "@/components/verified-badge";
import { timePkt, todayPkt } from "@/lib/datetime";
import { CHAT_THEMES, DEFAULT_CHAT_THEME, parseChatTheme, type ChatThemeId } from "@/lib/chat-theme";
import type { ChatMessageView } from "@/server/chat";

const MAX_FILE = 4 * 1024 * 1024;
const POLL_MS = 5000;
const THEME_KEY = "nexus-chat-theme";
const THEME_EVENT = "nexus-chat-theme-change";

function subscribe(cb: () => void) {
  window.addEventListener(THEME_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => { window.removeEventListener(THEME_EVENT, cb); window.removeEventListener("storage", cb); };
}
const readTheme = (): ChatThemeId => parseChatTheme(window.localStorage.getItem(THEME_KEY));

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const dayLabel = (iso: string) => { const d = todayPkt(new Date(iso)); return d === todayPkt() ? "Today" : d; };

interface ChatPanelProps {
  canModerate: boolean;
  /** null = team room; a user id = that employee's private conversation with the administrators. */
  thread?: string | null;
  title?: string;
  subtitle?: string;
}

export function ChatPanel({ canModerate, thread = null, title = "Team chat", subtitle = "Everyone in the company can read this room." }: ChatPanelProps) {
  const query = thread ? `?with=${encodeURIComponent(thread)}` : "";
  const theme = useSyncExternalStore(subscribe, readTheme, () => DEFAULT_CHAT_THEME);
  const [messages, setMessages] = useState<ChatMessageView[] | null>(null);
  const [me, setMe] = useState("");
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/chat${query}`, { cache: "no-store" });
      const j = (await res.json()) as { ok?: boolean; me?: string; messages?: ChatMessageView[]; error?: string };
      if (!res.ok || !j.messages) { setError(j.error ?? "Could not load the chat."); return; }
      setMe(j.me ?? "");
      setMessages(j.messages);
    } catch {
      setError("Network problem. Trying again…");
    }
  }, [query]);

  useEffect(() => {
    const first = window.setTimeout(() => void load(), 0);
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, POLL_MS);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [load]);

  useEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  function onScroll() {
    const el = list.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  function pick(f: File | undefined) {
    setError(null);
    if (!f) return setFile(null);
    if (f.size > MAX_FILE) { setError("The file is larger than 4 MB."); if (fileInput.current) fileInput.current.value = ""; return; }
    setFile(f);
  }

  async function send() {
    if (busy || (!text.trim() && !file)) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("body", text);
      if (thread) form.append("with", thread);
      if (file) form.append("file", file);
      const res = await fetch("/api/chat", { method: "POST", body: form });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || j.ok === false) { setError(j.error ?? "Could not send the message."); return; }
      setText("");
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      stick.current = true;
      await load();
    } catch {
      setError("Network problem. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm("Delete this message for everyone?")) return;
    const res = await fetch(`/api/chat/${id}`, { method: "DELETE" });
    if (!res.ok) setError("Could not delete the message.");
    await load();
  }

  function chooseTheme(id: ChatThemeId) {
    window.localStorage.setItem(THEME_KEY, id);
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  let lastDay = "";
  return (
    <section className="chat overflow-hidden rounded-2xl border" data-chat-theme={theme} aria-labelledby="chat-h" data-testid="chat">
      <header className="chat-bar flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <h2 id="chat-h" className="text-sm font-semibold">{title}</h2>
          <p className="text-xs opacity-70">{subtitle}</p>
        </div>
        <label className="flex items-center gap-2 text-xs">
          <span>Chat theme</span>
          <select value={theme} onChange={(e) => chooseTheme(parseChatTheme(e.target.value))} className="h-8 rounded-lg border border-line bg-white px-2 text-xs text-ink outline-none focus:border-accent">
            {CHAT_THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </label>
      </header>

      <div ref={list} onScroll={onScroll} role="log" aria-live="polite" aria-label={`${title} messages`} className="chat-body h-[58vh] min-h-72 space-y-2 overflow-y-auto px-3 py-4">
        {messages === null && <p className="py-10 text-center text-sm opacity-70">Loading…</p>}
        {messages?.length === 0 && <p className="py-10 text-center text-sm opacity-70" data-testid="chat-empty">{thread ? "No messages yet. Write to start the conversation." : "No messages yet. Say hello to the team."}</p>}
        {messages?.map((m) => {
          const day = dayLabel(m.createdAt);
          const divider = day !== lastDay ? <p className="py-2 text-center text-xs opacity-70">{day}</p> : null;
          lastDay = day;
          const mine = m.author.id === me;
          return (
            <div key={m.id}>
              {divider}
              <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                <div className={`chat-bubble max-w-[85%] rounded-2xl px-3 py-2 text-sm ${mine ? "chat-mine" : "chat-theirs"}`} data-testid="chat-message">
                  {!mine && <p className="mb-0.5 flex items-center gap-1 text-xs font-semibold">{m.author.name}{m.author.verified && <VerifiedBadge size={13} />}{m.author.role === "SUPER_ADMIN" && <span className="font-normal opacity-70">· admin</span>}</p>}
                  {m.deleted ? <p className="italic opacity-70">This message was deleted</p> : (
                    <>
                      {m.body && <p className="whitespace-pre-wrap break-words">{m.body}</p>}
                      {m.file && (m.file.isImage ? (
                        <a href={`/api/chat/files/${m.id}`} target="_blank" rel="noopener noreferrer" className="mt-1 block">
                          <img src={`/api/chat/files/${m.id}`} alt={m.file.name} className="max-h-56 max-w-full rounded-lg" />
                        </a>
                      ) : (
                        <a href={`/api/chat/files/${m.id}`} download className="mt-1 flex items-center gap-2 rounded-lg bg-black/10 px-2.5 py-2 underline-offset-2 hover:underline">
                          <span aria-hidden>📎</span><span className="min-w-0 truncate">{m.file.name}</span><span className="shrink-0 text-xs opacity-80">{kb(m.file.size)}</span>
                        </a>
                      ))}
                    </>
                  )}
                  <p className="mt-1 flex items-center justify-end gap-2 text-[11px] opacity-70">
                    {timePkt(new Date(m.createdAt))}
                    {!m.deleted && (mine || canModerate) && <button type="button" onClick={() => void remove(m.id)} className="underline" aria-label={`Delete message from ${m.author.name}`}>Delete</button>}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="chat-bar border-t px-3 py-3">
        {error && <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-danger">{error}</p>}
        {file && (
          <p className="mb-2 flex items-center gap-2 rounded-lg bg-black/10 px-3 py-1.5 text-xs" data-testid="chat-file-chip">
            <span aria-hidden>📎</span><span className="min-w-0 flex-1 truncate">{file.name} · {kb(file.size)}</span>
            <button type="button" className="underline" onClick={() => { setFile(null); if (fileInput.current) fileInput.current.value = ""; }}>Remove</button>
          </p>
        )}
        <div className="flex items-end gap-2">
          <label className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-line bg-white text-ink hover:bg-bg-warm" title="Attach a file (PDF, image, DOCX, XLSX, up to 4 MB)">
            <span aria-hidden>📎</span><span className="sr-only">Attach a file</span>
            <input ref={fileInput} data-testid="chat-file" type="file" className="sr-only" accept="image/png,image/jpeg,image/webp,application/pdf,.docx,.xlsx" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); } }}
            rows={1}
            maxLength={2000}
            aria-label="Write a message"
            placeholder="Write a message…  (Enter to send, Shift+Enter for a new line)"
            className="max-h-32 min-h-10 flex-1 resize-y rounded-xl border border-line bg-white px-3 py-2 text-sm text-ink outline-none focus:border-accent"
          />
          <button type="button" onClick={() => void send()} disabled={busy || (!text.trim() && !file)} className="chat-send h-10 shrink-0 rounded-xl px-4 text-sm font-medium disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
        </div>
      </div>
    </section>
  );
}
