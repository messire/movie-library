import type { ThemeDefinition } from "../types";

export const noir: ThemeDefinition = {
  id: "noir",
  name: "Noir",
  description: "Детективное бюро: монохром, газетная типографика, досье, картотека и красный штемпель.",
  colorScheme: "light",
  swatches: { bg: "#d8d5cd", surface: "#f2efe7", accent: "#161514", text: "#161514", muted: "#4d4a45" },
  load: () => import("./theme").then((m) => m.default),
};
