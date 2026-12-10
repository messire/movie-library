import "@fontsource/noto-serif/latin-600.css";
import "@fontsource/noto-serif/cyrillic-600.css";
import "@fontsource/pt-sans/latin-400.css";
import "@fontsource/pt-sans/cyrillic-400.css";
import "@fontsource/pt-sans/latin-700.css";
import "@fontsource/pt-sans/cyrillic-700.css";
import "./ronin.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// A few petals drifting down and sideways.
const petals: ParticleSpec = {
  opacity: 0.8,
  count: (w, h) => Math.max(6, Math.round((w * h) / 90000)),
  spawn: (w, h, initial) => ({ x: rand(-50, w), y: initial ? rand(0, h) : -20, vx: rand(10, 30), vy: rand(18, 40), size: rand(4, 7), life: 0, seed: Math.random() }),
  step: (p, dt, w, h) => {
    p.x += (p.vx + Math.sin(p.life * 1.3 + p.seed * 7) * 14) * dt;
    p.y += p.vy * dt;
    p.life += dt;
    return p.y < h + 20 && p.x < w + 40;
  },
  draw: (ctx, p) => {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.life * 0.8 + p.seed * 6);
    ctx.fillStyle = "rgba(226, 150, 160, 0.55)";
    ctx.beginPath();
    ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  },
};

function Ambient() {
  return <ParticleCanvas spec={petals} />;
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("собрание"),
    Poster: makePoster("enso", undefined, 2),
    Ambient,
    CompletionEffect: makeCompletion("hanko", { download: "Готово", import: "Собрание пополнено" }, "✓"),
  },
};
export default module;
