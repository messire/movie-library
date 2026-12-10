import type { ThemeDefinition } from "../types";

export const retroVhs: ThemeDefinition = {
  id: "retro-vhs",
  name: "Retro VHS",
  description: "Тёплый аналоговый видеопрокат: кассетные этикетки, CRT-фактура, механические счётчики.",
  colorScheme: "dark",
  swatches: { bg: "#1c1915", surface: "#27221c", accent: "#ff7a2f", text: "#f2e6d0", muted: "#c2b398" },
  load: () => import("./theme").then((m) => m.default),
};
