import type { ThemeDefinition } from "../types";

export const rpg: ThemeDefinition = {
  id: "rpg",
  name: "RPG",
  description: "Фэнтезийный архив: свитки и книги, состаренный пергамент, латунь, инвентарные ячейки.",
  colorScheme: "light",
  swatches: { bg: "#e2d0a8", surface: "#f4e8cb", accent: "#7a2e1d", text: "#2b1d10", muted: "#5c4630" },
  load: () => import("./theme").then((m) => m.default),
};
