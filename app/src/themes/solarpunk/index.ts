import type { ThemeDefinition } from "../types";

export const solarpunk: ThemeDefinition = {
  id: "solarpunk",
  name: "Solarpunk",
  description: "Светлый органический футуризм: зелень, солнечные акценты, мягкая геометрия и природные текстуры.",
  colorScheme: "light",
  swatches: { bg: "#edf4e4", surface: "#fbfdf7", accent: "#2e7a31", text: "#1d2b1a", muted: "#4a5e45" },
  load: () => import("./theme").then((m) => m.default),
};
