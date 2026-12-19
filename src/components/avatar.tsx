/** Profile picture, or the person's initials when there is none. `version` changes on every upload so the browser never shows a stale picture. */
export function Avatar({ name, version, size = 36 }: { name: string; version: string | null; size?: number }) {
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("") || "?";
  const box = { width: size, height: size } as const;
  return version ? (
    <img src={`/api/account/avatar?v=${encodeURIComponent(version)}`} alt="" width={size} height={size} style={box} className="shrink-0 rounded-full border border-line object-cover" />
  ) : (
    <span aria-hidden style={{ ...box, fontSize: size * 0.4 }} className="grid shrink-0 place-items-center rounded-full bg-accent-soft font-semibold text-accent-ink">{initials}</span>
  );
}

/** Cache-busting token taken from the stored file name (it is random per upload). */
export const avatarVersion = (path: string | null | undefined): string | null => (path ? (path.split("/").pop() ?? null) : null);
