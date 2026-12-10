import { makeCompletion } from "../fx/renderers";
import type { ThemeModule } from "../types";
import "./arctic.css";

// Arctic keeps the shared renderers; only a calm completion notice is its own.
export const arcticModule: ThemeModule = {
  renderers: {
    CompletionEffect: makeCompletion("arctic", { download: "Загрузка завершена", import: "Библиотека обновлена" }, "✓"),
  },
};
