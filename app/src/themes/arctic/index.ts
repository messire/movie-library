import type { ThemeDefinition } from "../types";

// Arctic is the token baseline in styles/tokens.css, so it needs no extra stylesheet and cannot
// fail to load: that is what makes it a safe fallback.
export const arctic: ThemeDefinition = {
  id: "arctic",
  name: "Arctic",
  description: "Светлая холодная тема: белый и ледяной серо-синий, строгая геометрия, читаемые таблицы.",
  colorScheme: "light",
  swatches: { bg: "#eef2f6", surface: "#ffffff", accent: "#1f5fbf", text: "#17202b", muted: "#556274" },
  load: () => Promise.resolve({}),
};
