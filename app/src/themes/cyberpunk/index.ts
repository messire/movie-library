import type { ThemeDefinition } from "../types";

export const cyberpunk: ThemeDefinition = {
  id: "cyberpunk",
  name: "Cyberpunk",
  description: "Цифровой архив и HUD: тёмная база, холодный неон, угловатые панели, техническая графика.",
  colorScheme: "dark",
  swatches: { bg: "#07090f", surface: "#0d121c", accent: "#00e5ff", text: "#d8f3ff", muted: "#8aa7b8" },
  load: () => import("./theme").then((m) => m.default),
};
