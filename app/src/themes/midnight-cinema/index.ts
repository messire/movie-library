import type { ThemeDefinition } from "../types";

export const midnightCinema: ThemeDefinition = {
  id: "midnight-cinema",
  name: "Midnight Cinema",
  description: "Тёмный кинозал: графит, бордо и тёплый свет, карточки-билеты, киноплёнка.",
  colorScheme: "dark",
  swatches: { bg: "#120d10", surface: "#1d1519", accent: "#d4a24c", text: "#f1e6dc", muted: "#b9a79a" },
  load: () => import("./theme").then((m) => m.default),
};
