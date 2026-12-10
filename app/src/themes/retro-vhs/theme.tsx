import "@fontsource/press-start-2p/latin-400.css";
import "@fontsource/press-start-2p/cyrillic-400.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/cyrillic-400.css";
import "@fontsource/ibm-plex-mono/latin-600.css";
import "@fontsource/ibm-plex-mono/cyrillic-600.css";
import "./retro-vhs.css";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// A soft tracking band rolls down slowly over static scanlines. No flicker, no strobe.
function Ambient() {
  return (
    <>
      <div className="vhs-scan" />
      <div className="vhs-tracking" />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("видеопрокат"),
    Poster: makePoster("cassette", () => "VHS", 3),
    Ambient,
    CompletionEffect: makeCompletion("osd", { download: "▶ ЗАПИСЬ ГОТОВА", import: "▶ НОВЫЕ КАССЕТЫ" }),
  },
};
export default module;
