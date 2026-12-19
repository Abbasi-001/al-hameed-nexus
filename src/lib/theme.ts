/** Colour themes. The choice is a plain cookie (not sensitive) so the server can render the right theme with no flash. */
export const THEMES = [
  { id: "light", label: "Light" },
  { id: "dark", label: "Dark" },
  { id: "ocean", label: "Ocean (blue)" },
  { id: "forest", label: "Forest (green)" },
  { id: "royal", label: "Royal (purple)" },
  { id: "sunset", label: "Sunset (warm)" },
  { id: "rose", label: "Rose (pink)" },
  { id: "midnight", label: "Midnight (dark blue)" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const THEME_COOKIE = "nexus-theme";
export const DEFAULT_THEME: ThemeId = "light";

export function parseTheme(value: string | undefined | null): ThemeId {
  return THEMES.find((t) => t.id === value)?.id ?? DEFAULT_THEME;
}
