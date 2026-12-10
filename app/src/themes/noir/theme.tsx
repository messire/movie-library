import "@fontsource/playfair-display/latin-700.css";
import "@fontsource/playfair-display/cyrillic-700.css";
import "@fontsource/pt-serif/latin-400.css";
import "@fontsource/pt-serif/cyrillic-400.css";
import "@fontsource/pt-serif/latin-700.css";
import "@fontsource/pt-serif/cyrillic-700.css";
import "@fontsource/pt-mono/latin-400.css";
import "@fontsource/pt-mono/cyrillic-400.css";
import "./noir.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Thin slanted rain behind the paperwork.
const rain: ParticleSpec = {
  opacity: 0.35,
  count: (w, h) => Math.round((w * h) / 9000),
  spawn: (w, h, initial) => ({ x: rand(-100, w), y: initial ? rand(0, h) : -30, vx: 90, vy: rand(520, 700), size: rand(10, 22), life: 0, seed: Math.random() }),
  draw: (ctx, p) => {
    ctx.strokeStyle = "rgba(40, 40, 44, 0.35)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - p.size * 0.13, p.y - p.size);
    ctx.stroke();
  },
};

function Ambient() {
  return (
    <>
      <ParticleCanvas spec={rain} />
      <div className="noir-smoke" />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("картотека"),
    Poster: makePoster("dossier", (m) => `ДЕЛО № ${String(m.id).padStart(4, "0")}`, 2),
    Ambient,
    CompletionEffect: makeCompletion("stamp", { download: "Дело закрыто", import: "Новые дела в картотеке" }),
  },
};
export default module;
