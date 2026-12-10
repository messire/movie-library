import "@fontsource/kurale/latin-400.css";
import "@fontsource/kurale/cyrillic-400.css";
import "@fontsource/alice/latin-400.css";
import "@fontsource/alice/cyrillic-400.css";
import "./corsair.css";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Two layers of waves along the bottom and slow clouds; CSS only.
function Ambient() {
  return (
    <>
      <div className="cs-clouds" />
      <div className="cs-waves cs-waves--back" />
      <div className="cs-waves cs-waves--front" />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("судовой журнал"),
    Poster: makePoster("map", (m) => `лист ${m.id}`, 3),
    Ambient,
    CompletionEffect: makeCompletion("compass", { download: "Груз на борту", import: "Записано в судовой журнал" }, "✵"),
  },
};
export default module;
