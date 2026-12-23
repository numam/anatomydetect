import "@/global.css";

import { Platform } from "react-native";

export const Colors = {
  light: {
    text: "#17251C",
    background: "#F6F8F3",
    backgroundElement: "#FFFFFF",
    backgroundCard: "#FFFFFF",
    backgroundSelected: "#E8F4EB",
    textSecondary: "#627267",
    accent: "#168447",
    accentDark: "#0F6635",
    accentBg: "#E7F5EB",
    danger: "#C0392B",
    success: "#168447",
    border: "#E3EAE4",
    overlay: "rgba(15,35,23,0.42)",
  },
  dark: {
    text: "#17251C",
    background: "#F6F8F3",
    backgroundElement: "#FFFFFF",
    backgroundCard: "#FFFFFF",
    backgroundSelected: "#E8F4EB",
    textSecondary: "#627267",
    accent: "#168447",
    accentDark: "#0F6635",
    accentBg: "#E7F5EB",
    danger: "#C0392B",
    success: "#168447",
    border: "#E3EAE4",
    overlay: "rgba(15,35,23,0.42)",
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: "system-ui",
    serif: "ui-serif",
    rounded: "ui-rounded",
    mono: "ui-monospace",
  },
  default: {
    sans: "normal",
    serif: "serif",
    rounded: "normal",
    mono: "monospace",
  },
  web: {
    sans: "var(--font-display)",
    serif: "var(--font-serif)",
    rounded: "var(--font-rounded)",
    mono: "var(--font-mono)",
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 12,
  four: 16,
  five: 20,
  six: 24,
  seven: 32,
  eight: 48,
  nine: 64,
} as const;

export const Radius = {
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

export const BottomTabInset = 0;
export const MaxContentWidth = 800;
