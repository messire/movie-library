import type { ThemeDefinition } from "../types";

export const corsair: ThemeDefinition = {
  id: "corsair",
  name: "Corsair",
  description: "Тёмное море, пергамент, кожа и латунь: капитанский журнал, карты и сундуки коллекции.",
  colorScheme: "dark",
  swatches: { bg: "#0d1b26", surface: "#142736", accent: "#d9a441", text: "#efe3c4", muted: "#b9ab8c" },
  load: () => import("./theme").then((m) => m.default),
};
