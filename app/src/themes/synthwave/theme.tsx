import "@fontsource/unbounded/latin-600.css";
import "@fontsource/unbounded/cyrillic-600.css";
import "@fontsource/montserrat/latin-400.css";
import "@fontsource/montserrat/cyrillic-400.css";
import "@fontsource/montserrat/latin-600.css";
import "@fontsource/montserrat/cyrillic-600.css";
import "./synthwave.css";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// The horizon grid scrolls slowly toward the viewer; pure CSS, so it costs almost nothing.
function Ambient() {
  return (
    <div className="sw-horizon">
      <div className="sw-sun" />
      <div className="sw-grid" />
    </div>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("видеотека 80-х"),
    Poster: makePoster("sun", undefined, 2),
    Ambient,
    CompletionEffect: makeCompletion("neon", { download: "Загрузка завершена", import: "Библиотека пополнена" }, "✦"),
  },
};
export default module;
