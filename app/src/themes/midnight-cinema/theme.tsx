import "@fontsource/oswald/latin-500.css";
import "@fontsource/oswald/cyrillic-500.css";
import "@fontsource/pt-sans/latin-400.css";
import "@fontsource/pt-sans/cyrillic-400.css";
import "@fontsource/pt-sans/latin-700.css";
import "@fontsource/pt-sans/cyrillic-700.css";
import "./midnight-cinema.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Dust drifting in the projector beam.
const dust: ParticleSpec = {
  opacity: 0.55,
  count: (w, h) => Math.round((w * h) / 26000),
  spawn: (w, h, initial) => ({
    x: rand(w * 0.15, w * 0.85),
    y: initial ? rand(0, h) : h + 10,
    vx: rand(-4, 4),
    vy: rand(-14, -5),
    size: rand(0.6, 1.8),
    life: 0,
    seed: Math.random(),
  }),
  draw: (ctx, p, t) => {
    const a = 0.25 + 0.25 * Math.sin(t * 0.8 + p.seed * 6);
    ctx.fillStyle = `rgba(255, 214, 150, ${a})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
  },
};

function Ambient() {
  return (
    <>
      <div className="mc-beam" />
      <ParticleCanvas spec={dust} />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("кинозал"),
    Poster: makePoster("ticket", (m) => `сеанс № ${m.id}`, 2),
    Ambient,
    CompletionEffect: makeCompletion("ticket", { download: "Сеанс готов", import: "Новые фильмы в программе" }, "★"),
  },
};
export default module;
