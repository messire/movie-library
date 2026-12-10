import type { ThemeDefinition } from "../types";

export const ronin: ThemeDefinition = {
  id: "ronin",
  name: "Ronin",
  description: "Светлая рисовая бумага, тушь и киноварь, тонкие линии и печати, японский минимализм.",
  colorScheme: "light",
  swatches: { bg: "#f3efe6", surface: "#fbf8f2", accent: "#b8322a", text: "#1c1a17", muted: "#5e5850" },
  load: () => import("./theme").then((m) => m.default),
};
