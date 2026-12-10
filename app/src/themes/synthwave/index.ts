import type { ThemeDefinition } from "../types";

export const synthwave: ThemeDefinition = {
  id: "synthwave",
  name: "Synthwave",
  description: "Неоновый ретрофутуризм 80-х: фиолетово-розовые градиенты, солнце и сетка горизонта.",
  colorScheme: "dark",
  swatches: { bg: "#1a0b2e", surface: "#24113d", accent: "#ff4fd8", text: "#fbe9ff", muted: "#c7a8dc" },
  load: () => import("./theme").then((m) => m.default),
};
