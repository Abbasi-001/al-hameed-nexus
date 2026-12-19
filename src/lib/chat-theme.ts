/** Colour schemes for the chat only (separate from the app theme). The pick is kept in this browser. */
export const CHAT_THEMES = [
  { id: "classic", label: "Classic (follows app theme)" },
  { id: "ocean", label: "Ocean" },
  { id: "forest", label: "Forest" },
  { id: "sunset", label: "Sunset" },
  { id: "rose", label: "Rose" },
  { id: "midnight", label: "Midnight" },
] as const;

export type ChatThemeId = (typeof CHAT_THEMES)[number]["id"];
export const DEFAULT_CHAT_THEME: ChatThemeId = "classic";

export function parseChatTheme(value: string | undefined | null): ChatThemeId {
  return CHAT_THEMES.find((t) => t.id === value)?.id ?? DEFAULT_CHAT_THEME;
}
