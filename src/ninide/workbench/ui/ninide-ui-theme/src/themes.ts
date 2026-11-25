 













export type ThemeName = "ninide" | "ninide-dark";

export type ThemeType = "dark" | "light";

export interface ThemeDefinition {
  name: ThemeName;
  label: string;
  type: ThemeType;
  font?: string;
  headingFont?: string;
   
  accent: string;
  vars: Record<string, string>;
}

interface ThemeDefinitionSource extends Omit<ThemeDefinition, "name"> {
  name: string;
}

 









const NINIDE_LIGHT_ACCENT = "#1A1A1A";
const NINIDE_DARK_ACCENT = "#E6E6E6";

 








export const BASE_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif';

export const BASE_MONO_STACK =
  'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

 
export const LIGHT_BASE: Record<string, string> = {
  "--wb-bg-primary": "#FFFFFF",
  "--wb-bg-secondary": "#F8F8F8",
  "--wb-bg-tertiary": "#F2F2F2",
  "--wb-bg-elevated": "#FFFFFF",
  "--wb-bg-overlay": "rgba(0, 0, 0, 0.4)",
  "--wb-fg-primary": "#3B3B3B",
  "--wb-fg-secondary": "#616161",
  "--wb-fg-tertiary": "#767676",
  "--wb-border": "#E5E5E5",
  "--wb-border-soft": "#E5E5E5",
  "--wb-accent": NINIDE_LIGHT_ACCENT,
  "--wb-accent-soft": "rgba(0, 0, 0, 0.08)",
  "--wb-accent-fg": "#FFFFFF",
  "--wb-danger": "#F85149",
  "--wb-success": "#2EA043",
  "--wb-warning": "#895503",
  "--wb-shadow": "none",
  "--wb-shadow-md": "none",
  "--wb-shadow-lg": "none",
  "--wb-radius-sm": "2px",
  "--wb-radius-md": "4px",
  "--wb-radius-lg": "4px",
  "--wb-radius-xl": "6px",
  "--wb-font": BASE_FONT_STACK,
  "--wb-font-mono": BASE_MONO_STACK,
};

export const DARK_BASE: Record<string, string> = {
  "--wb-bg-primary": "#1F1F1F",
  "--wb-bg-secondary": "#181818",
  "--wb-bg-tertiary": "#2B2B2B",
  "--wb-bg-elevated": "#202020",
  "--wb-bg-overlay": "rgba(0, 0, 0, 0.6)",
  "--wb-fg-primary": "#CCCCCC",
  "--wb-fg-secondary": "#9D9D9D",
  "--wb-fg-tertiary": "#767676",
  "--wb-border": "#2B2B2B",
  "--wb-border-soft": "#2B2B2B",
  "--wb-accent": NINIDE_DARK_ACCENT,
  "--wb-accent-soft": "rgba(255, 255, 255, 0.14)",
  "--wb-accent-fg": "#111111",
  "--wb-danger": "#F85149",
  "--wb-success": "#3FB950",
  "--wb-warning": "#E2C08D",
  "--wb-shadow": "none",
  "--wb-shadow-md": "none",
  "--wb-shadow-lg": "none",
  "--wb-radius-sm": "2px",
  "--wb-radius-md": "4px",
  "--wb-radius-lg": "4px",
  "--wb-radius-xl": "6px",
  "--wb-font": BASE_FONT_STACK,
  "--wb-font-mono": BASE_MONO_STACK,
};

 
 
const LEGACY_THEME_DEFINITIONS: ReadonlyArray<ThemeDefinitionSource> = [
  {
     
     
     
    name: "ninide",
    label: "Light Modern",
    type: "light",
    accent: NINIDE_LIGHT_ACCENT,
    vars: {},
  },
  {
     
     
    name: "ninide-dark",
    label: "Dark Modern",
    type: "dark",
    accent: NINIDE_DARK_ACCENT,
    vars: {},
  },
  {
    name: "claude",
    label: "Claude",
    type: "dark",
    font: '"Space Grotesk", var(--wb-font)',
    headingFont: '"Playfair Display", Georgia, serif',
    accent: "#cc785c",
    vars: {
      "--wb-bg-primary": "oklch(0.13 0.01 45)",
      "--wb-bg-secondary": "oklch(0.16 0.01 45)",
      "--wb-bg-tertiary": "oklch(0.2 0.01 45)",
      "--wb-bg-elevated": "oklch(0.18 0.01 45)",
      "--wb-fg-primary": "oklch(0.93 0.02 60)",
      "--wb-fg-secondary": "oklch(0.78 0.02 60)",
      "--wb-fg-tertiary": "oklch(.6 0.02 60)",
      "--wb-border": "oklch(1 0 0 / 9%)",
      "--wb-border-soft": "oklch(1 0 0 / 6%)",
      "--wb-accent": "oklch(0.72 0.12 45)",
      "--wb-accent-soft": "oklch(0.72 0.12 45 / 0.16)",
      "--wb-accent-fg": "oklch(0.13 0.01 45)",
    },
  },
  {
    name: "black",
    label: "Black",
    type: "dark",
    accent: "#737373",
    vars: {
      "--wb-bg-primary": "oklch(0.1 0 0)",
      "--wb-bg-secondary": "oklch(0.14 0 0)",
      "--wb-bg-tertiary": "oklch(0.18 0 0)",
      "--wb-bg-elevated": "oklch(0.16 0 0)",
      "--wb-fg-primary": "oklch(0.95 0 0)",
      "--wb-fg-secondary": "oklch(0.7 0 0)",
      "--wb-fg-tertiary": "oklch(0.5 0 0)",
      "--wb-border": "oklch(1 0 0 / 8%)",
      "--wb-border-soft": "oklch(1 0 0 / 5%)",
      "--wb-accent": "oklch(0.95 0 0)",
      "--wb-accent-soft": "oklch(0.95 0 0 / 0.12)",
      "--wb-accent-fg": "oklch(0.1 0 0)",
    },
  },
  {
    name: "white",
    label: "White",
    type: "light",
    accent: "#737373",
    vars: {},
  },
  {
    name: "midnight-ocean",
    label: "Midnight Ocean",
    type: "dark",
    accent: "#3b82f6",
    vars: {
      "--wb-bg-primary": "oklch(0.16 0.03 240)",
      "--wb-bg-secondary": "oklch(0.2 0.03 240)",
      "--wb-bg-tertiary": "oklch(0.24 0.03 240)",
      "--wb-bg-elevated": "oklch(0.22 0.03 240)",
      "--wb-fg-primary": "oklch(0.95 0.01 240)",
      "--wb-fg-secondary": "oklch(0.75 0.02 240)",
      "--wb-fg-tertiary": "oklch(0.55 0.02 240)",
      "--wb-border": "oklch(0.4 0.04 240)",
      "--wb-border-soft": "oklch(0.32 0.04 240)",
      "--wb-accent": "oklch(0.7 0.15 240)",
      "--wb-accent-soft": "oklch(0.7 0.15 240 / 0.15)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
    },
  },
  {
    name: "aurora",
    label: "Aurora",
    type: "dark",
    accent: "#22d3ee",
    vars: {
      "--wb-bg-primary": "oklch(0.14 0.04 200)",
      "--wb-bg-secondary": "oklch(0.18 0.05 195)",
      "--wb-bg-tertiary": "oklch(0.22 0.06 190)",
      "--wb-bg-elevated": "oklch(0.2 0.05 195)",
      "--wb-fg-primary": "oklch(0.95 0.02 200)",
      "--wb-fg-secondary": "oklch(0.75 0.05 200)",
      "--wb-fg-tertiary": "oklch(0.55 0.05 200)",
      "--wb-border": "oklch(0.35 0.07 195)",
      "--wb-border-soft": "oklch(0.28 0.06 195)",
      "--wb-accent": "oklch(0.78 0.16 200)",
      "--wb-accent-soft": "oklch(0.78 0.16 200 / 0.16)",
      "--wb-accent-fg": "oklch(0.12 0.04 200)",
    },
  },
  {
    name: "ember",
    label: "Ember",
    type: "dark",
    accent: "#f97316",
    vars: {
      "--wb-bg-primary": "oklch(0.15 0.02 35)",
      "--wb-bg-secondary": "oklch(0.19 0.03 35)",
      "--wb-bg-tertiary": "oklch(0.23 0.04 35)",
      "--wb-bg-elevated": "oklch(0.21 0.03 35)",
      "--wb-fg-primary": "oklch(0.95 0.02 50)",
      "--wb-fg-secondary": "oklch(0.75 0.04 50)",
      "--wb-fg-tertiary": "oklch(0.55 0.04 50)",
      "--wb-border": "oklch(0.38 0.05 35)",
      "--wb-border-soft": "oklch(0.3 0.04 35)",
      "--wb-accent": "oklch(0.74 0.17 45)",
      "--wb-accent-soft": "oklch(0.74 0.17 45 / 0.16)",
      "--wb-accent-fg": "oklch(0.13 0.02 35)",
    },
  },
  {
    name: "forest",
    label: "Forest",
    type: "dark",
    accent: "#10b981",
    vars: {
      "--wb-bg-primary": "oklch(0.16 0.02 150)",
      "--wb-bg-secondary": "oklch(0.2 0.03 150)",
      "--wb-bg-tertiary": "oklch(0.24 0.03 150)",
      "--wb-bg-elevated": "oklch(0.22 0.03 150)",
      "--wb-fg-primary": "oklch(0.95 0.02 150)",
      "--wb-fg-secondary": "oklch(0.75 0.04 150)",
      "--wb-fg-tertiary": "oklch(0.55 0.04 150)",
      "--wb-border": "oklch(0.36 0.04 150)",
      "--wb-border-soft": "oklch(0.28 0.03 150)",
      "--wb-accent": "oklch(0.72 0.15 155)",
      "--wb-accent-soft": "oklch(0.72 0.15 155 / 0.16)",
      "--wb-accent-fg": "oklch(0.13 0.02 150)",
    },
  },
  {
    name: "cyber",
    label: "Cyber",
    type: "dark",
    font: '"JetBrains Mono", var(--wb-font-mono)',
    accent: "#22ff88",
    vars: {
      "--wb-bg-primary": "oklch(0.12 0.04 290)",
      "--wb-bg-secondary": "oklch(0.16 0.05 290)",
      "--wb-bg-tertiary": "oklch(0.2 0.06 290)",
      "--wb-bg-elevated": "oklch(0.18 0.05 290)",
      "--wb-fg-primary": "oklch(0.95 0.05 290)",
      "--wb-fg-secondary": "oklch(0.78 0.08 290)",
      "--wb-fg-tertiary": "oklch(0.6 0.08 290)",
      "--wb-border": "oklch(0.38 0.08 290)",
      "--wb-border-soft": "oklch(0.3 0.07 290)",
      "--wb-accent": "oklch(0.82 0.22 145)",
      "--wb-accent-soft": "oklch(0.82 0.22 145 / 0.16)",
      "--wb-accent-fg": "oklch(0.12 0.04 290)",
    },
  },
  {
    name: "matrix",
    label: "Matrix",
    type: "dark",
    font: '"JetBrains Mono", var(--wb-font-mono)',
    accent: "#00ff41",
    vars: {
      "--wb-bg-primary": "oklch(0.08 0.03 145)",
      "--wb-bg-secondary": "oklch(0.1 0.04 145)",
      "--wb-bg-tertiary": "oklch(0.12 0.05 145)",
      "--wb-bg-elevated": "oklch(0.11 0.04 145)",
      "--wb-fg-primary": "oklch(0.85 0.2 145)",
      "--wb-fg-secondary": "oklch(0.7 0.18 145)",
      "--wb-fg-tertiary": "oklch(0.5 0.15 145)",
      "--wb-border": "oklch(0.3 0.1 145)",
      "--wb-border-soft": "oklch(0.22 0.08 145)",
      "--wb-accent": "oklch(0.78 0.27 145)",
      "--wb-accent-soft": "oklch(0.78 0.27 145 / 0.18)",
      "--wb-accent-fg": "oklch(0.08 0.03 145)",
    },
  },
  {
    name: "paper",
    label: "Paper",
    type: "light",
    font: '"Cardo", Georgia, serif',
    accent: "#a07a4a",
    vars: {
      "--wb-bg-primary": "oklch(0.98 0.012 80)",
      "--wb-bg-secondary": "oklch(0.95 0.018 80)",
      "--wb-bg-tertiary": "oklch(0.92 0.022 80)",
      "--wb-bg-elevated": "oklch(0.99 0.008 80)",
      "--wb-fg-primary": "oklch(0.22 0.02 60)",
      "--wb-fg-secondary": "oklch(0.42 0.03 60)",
      "--wb-fg-tertiary": "oklch(0.58 0.03 60)",
      "--wb-border": "oklch(0.85 0.02 75)",
      "--wb-border-soft": "oklch(0.9 0.015 75)",
      "--wb-accent": "oklch(0.55 0.08 60)",
      "--wb-accent-soft": "oklch(0.55 0.08 60 / 0.12)",
      "--wb-accent-fg": "oklch(0.99 0.005 80)",
    },
  },
  {
    name: "sakura",
    label: "Sakura",
    type: "light",
    accent: "#ec4899",
    vars: {
      "--wb-bg-primary": "oklch(0.99 0.012 350)",
      "--wb-bg-secondary": "oklch(0.97 0.025 350)",
      "--wb-bg-tertiary": "oklch(0.94 0.04 350)",
      "--wb-bg-elevated": "oklch(0.99 0.015 350)",
      "--wb-fg-primary": "oklch(0.22 0.03 350)",
      "--wb-fg-secondary": "oklch(0.42 0.04 350)",
      "--wb-fg-tertiary": "oklch(0.58 0.04 350)",
      "--wb-border": "oklch(0.88 0.03 350)",
      "--wb-border-soft": "oklch(0.92 0.02 350)",
      "--wb-accent": "oklch(0.66 0.22 0)",
      "--wb-accent-soft": "oklch(0.66 0.22 0 / 0.12)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
    },
  },
  {
    name: "meadow",
    label: "Meadow",
    type: "light",
    accent: "#16a34a",
    vars: {
      "--wb-bg-primary": "oklch(0.99 0.01 150)",
      "--wb-bg-secondary": "oklch(0.96 0.02 150)",
      "--wb-bg-tertiary": "oklch(0.93 0.03 150)",
      "--wb-bg-elevated": "oklch(0.99 0.012 150)",
      "--wb-fg-primary": "oklch(0.22 0.02 150)",
      "--wb-fg-secondary": "oklch(0.42 0.03 150)",
      "--wb-fg-tertiary": "oklch(0.58 0.03 150)",
      "--wb-border": "oklch(0.86 0.03 150)",
      "--wb-border-soft": "oklch(0.91 0.02 150)",
      "--wb-accent": "oklch(0.6 0.17 150)",
      "--wb-accent-soft": "oklch(0.6 0.17 150 / 0.13)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
    },
  },
  {
    name: "sky",
    label: "Sky",
    type: "light",
    accent: "#0ea5e9",
    vars: {
      "--wb-bg-primary": "oklch(0.99 0.01 230)",
      "--wb-bg-secondary": "oklch(0.96 0.02 230)",
      "--wb-bg-tertiary": "oklch(0.93 0.03 230)",
      "--wb-bg-elevated": "oklch(0.99 0.012 230)",
      "--wb-fg-primary": "oklch(0.22 0.02 230)",
      "--wb-fg-secondary": "oklch(0.42 0.03 230)",
      "--wb-fg-tertiary": "oklch(0.58 0.03 230)",
      "--wb-border": "oklch(0.86 0.03 230)",
      "--wb-border-soft": "oklch(0.91 0.02 230)",
      "--wb-accent": "oklch(0.6 0.15 230)",
      "--wb-accent-soft": "oklch(0.6 0.15 230 / 0.13)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
    },
  },
  {
    name: "lavender",
    label: "Lavender",
    type: "light",
    accent: "#8b5cf6",
    vars: {
      "--wb-bg-primary": "oklch(0.99 0.012 290)",
      "--wb-bg-secondary": "oklch(0.96 0.025 290)",
      "--wb-bg-tertiary": "oklch(0.93 0.035 290)",
      "--wb-bg-elevated": "oklch(0.99 0.015 290)",
      "--wb-fg-primary": "oklch(0.22 0.03 290)",
      "--wb-fg-secondary": "oklch(0.42 0.04 290)",
      "--wb-fg-tertiary": "oklch(0.58 0.04 290)",
      "--wb-border": "oklch(0.86 0.03 290)",
      "--wb-border-soft": "oklch(0.91 0.025 290)",
      "--wb-accent": "oklch(0.6 0.18 290)",
      "--wb-accent-soft": "oklch(0.6 0.18 290 / 0.13)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
    },
  },
  {
    name: "apple",
    label: "Apple",
    type: "light",
    font: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", system-ui, sans-serif',
    accent: "#007aff",
    vars: {
      "--wb-bg-primary": "oklch(1 0 0)",
      "--wb-bg-secondary": "oklch(0.98 0.002 240)",
      "--wb-bg-tertiary": "oklch(0.95 0.003 240)",
      "--wb-bg-elevated": "oklch(1 0 0)",
      "--wb-fg-primary": "oklch(0.18 0 0)",
      "--wb-fg-secondary": "oklch(0.42 0 0)",
      "--wb-fg-tertiary": "oklch(0.6 0 0)",
      "--wb-border": "oklch(0.9 0 0)",
      "--wb-border-soft": "oklch(0.94 0 0)",
      "--wb-accent": "oklch(0.55 0.2 250)",
      "--wb-accent-soft": "oklch(0.55 0.2 250 / 0.12)",
      "--wb-accent-fg": "oklch(0.99 0 0)",
      "--wb-radius-md": "8px",
      "--wb-radius-lg": "12px",
      "--wb-radius-xl": "18px",
    },
  },
  {
    name: "win95",
    label: "Windows 95",
    type: "light",
    font: '"Pixelated MS Sans Serif", "MS Sans Serif", Tahoma, sans-serif',
    accent: "#008080",
    vars: {
      "--wb-bg-primary": "#c0c0c0",
      "--wb-bg-secondary": "#c0c0c0",
      "--wb-bg-tertiary": "#b0b0b0",
      "--wb-bg-elevated": "#dfdfdf",
      "--wb-bg-overlay": "#00000080",
      "--wb-fg-primary": "#000000",
      "--wb-fg-secondary": "#222222",
      "--wb-fg-tertiary": "#444444",
      "--wb-border": "#808080",
      "--wb-border-soft": "#a0a0a0",
      "--wb-accent": "#000080",
      "--wb-accent-soft": "#00008022",
      "--wb-accent-fg": "#ffffff",
      "--wb-danger": "#800000",
      "--wb-success": "#008000",
      "--wb-warning": "#808000",
      "--wb-shadow": "none",
      "--wb-shadow-md": "none",
      "--wb-radius-sm": "0",
      "--wb-radius-md": "0",
      "--wb-radius-lg": "0",
      "--wb-radius-xl": "0",
    },
  },
  {
    name: "winxp",
    label: "Windows XP",
    type: "light",
    font: '"Trebuchet MS", Tahoma, sans-serif',
    accent: "#245edb",
    vars: {
      "--wb-bg-primary": "#ece9d8",
      "--wb-bg-secondary": "#d6d2c2",
      "--wb-bg-tertiary": "#c1bcac",
      "--wb-bg-elevated": "#f1efe2",
      "--wb-bg-overlay": "#00000080",
      "--wb-fg-primary": "#1c1c1c",
      "--wb-fg-secondary": "#3c3c3c",
      "--wb-fg-tertiary": "#5c5c5c",
      "--wb-border": "#919b9c",
      "--wb-border-soft": "#adb2b3",
      "--wb-accent": "#3a6ea5",
      "--wb-accent-soft": "#3a6ea522",
      "--wb-accent-fg": "#ffffff",
      "--wb-danger": "#a02020",
      "--wb-success": "#208020",
      "--wb-warning": "#a08020",
    },
  },
];

function isSupportedTheme(theme: ThemeDefinitionSource): theme is ThemeDefinition {
  return theme.name === "ninide" || theme.name === "ninide-dark";
}

export const THEMES: ReadonlyArray<ThemeDefinition> =
  LEGACY_THEME_DEFINITIONS.filter(isSupportedTheme);

export function getLegacyThemeType(name: string | null | undefined): ThemeType | null {
  if (!name) return null;
  return LEGACY_THEME_DEFINITIONS.find((theme) => theme.name === name)?.type ?? null;
}

export const DEFAULT_DARK_THEME: ThemeName = "ninide-dark";
export const DEFAULT_LIGHT_THEME: ThemeName = "ninide";
export const DEFAULT_THEME_PAIR: { light: ThemeName; dark: ThemeName } = {
  light: DEFAULT_LIGHT_THEME,
  dark: DEFAULT_DARK_THEME,
};

export function getThemeByName(
  name: string | null | undefined,
): ThemeDefinition | null {
  if (!name) return null;
  return THEMES.find((t) => t.name === name) ?? null;
}

export function themesByType(type: ThemeType): ThemeDefinition[] {
  return THEMES.filter((t) => t.type === type);
}

export function resolveVars(name: ThemeName): Record<string, string> {
  const theme = getThemeByName(name);
  if (!theme) return {};
  const base = theme.type === "dark" ? DARK_BASE : LIGHT_BASE;
  return { ...base, ...theme.vars };
}

 








export function expandFontRefs(value: string | undefined): string | null {
  if (!value) return null;
  const expanded = value
    .replace(/var\(\s*--wb-font-mono\s*(?:,[^)]*)?\)/g, BASE_MONO_STACK)
    .replace(/var\(\s*--wb-font\s*(?:,[^)]*)?\)/g, BASE_FONT_STACK)
    .trim();
  return expanded.length > 0 ? expanded : null;
}

 








export function resolveThemeFontTokens(
  theme: ThemeDefinition | null | undefined,
): Record<string, string> {
  if (!theme) return {};
  const body = expandFontRefs(theme.font) ?? BASE_FONT_STACK;
  const heading = expandFontRefs(theme.headingFont) ?? body;
  return { "--wb-font": body, "--wb-font-heading": heading };
}

 





export function resolveThemeVars(
  name: ThemeName | string | null | undefined,
): Record<string, string> {
  if (!name) return {};
  const theme = getThemeByName(name as ThemeName);
  if (!theme) return {};
  return { ...resolveVars(theme.name), ...resolveThemeFontTokens(theme) };
}

const GOOGLE_FONT_RE = /['"]([A-Z][A-Za-z0-9 ]+?)['"]/;

export function extractGoogleFontFamily(
  value: string | undefined,
): string | null {
  if (!value) return null;
  const m = value.match(GOOGLE_FONT_RE);
  return m ? m[1].replace(/\s+/g, "+") : null;
}

export function buildFontStylesheetUrl(families: string[]): string | null {
  if (families.length === 0) return null;
  const params = families
    .map((f) => `family=${f}:wght@400;500;600;700`)
    .join("&");
  return `https://fonts.googleapis.com/css2?${params}&display=swap`;
}
