import "@fontsource/cormorant-garamond/latin-700.css";
import "@fontsource/cormorant-garamond/cyrillic-700.css";
import "@fontsource/philosopher/latin-400.css";
import "@fontsource/philosopher/cyrillic-400.css";
import "@fontsource/philosopher/latin-700.css";
import "@fontsource/philosopher/cyrillic-700.css";
import "./rpg.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Warm embers rising from candles at the bottom edge.
const embers: ParticleSpec = {
  opacity: 0.7,
  count: (w) => Math.round(w / 45),
  spawn: (w, h, initial) => ({ x: rand(0, w), y: initial ? rand(h * 0.4, h) : h + 6, vx: rand(-6, 6), vy: rand(-28, -12), size: rand(1, 2.4), life: 0, seed: Math.random() }),
  step: (p, dt, w, h) => {
    p.x += (p.vx + Math.sin(p.life * 2 + p.seed * 9) * 8) * dt;
    p.y += p.vy * dt;
    p.life += dt;
    return p.y > h * 0.25 && p.x > -10 && p.x < w + 10;
  },
  draw: (ctx, p) => {
    const a = Math.max(0, 0.7 - p.life * 0.05);
    ctx.fillStyle = `rgba(214, 120, 30, ${a})`;
    ctx.shadowColor = "rgba(255, 170, 60, 0.8)";
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  },
};

function Ambient() {
  return (
    <>
      <div className="rpg-candlelight" />
      <ParticleCanvas spec={embers} />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("библиотека свитков", "library"),
    Poster: makePoster("tome", (m) => `том ${m.id}`, 3),
    Ambient,
    CompletionEffect: makeCompletion("seal", { download: "Свиток получен", import: "Записано в летопись" }, "✶"),
  },
};
export default module;
