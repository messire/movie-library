import "@fontsource/comfortaa/latin-700.css";
import "@fontsource/comfortaa/cyrillic-700.css";
import "@fontsource/nunito/latin-400.css";
import "@fontsource/nunito/cyrillic-400.css";
import "@fontsource/nunito/latin-700.css";
import "@fontsource/nunito/cyrillic-700.css";
import "./solarpunk.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Leaves drifting through sunlight.
const leaves: ParticleSpec = {
  opacity: 0.75,
  count: (w, h) => Math.max(6, Math.round((w * h) / 110000)),
  spawn: (w, h, initial) => ({ x: initial ? rand(0, w) : -20, y: rand(0, h * 0.8), vx: rand(14, 30), vy: rand(4, 12), size: rand(5, 9), life: 0, seed: Math.random() }),
  step: (p, dt, w, h) => {
    p.x += p.vx * dt;
    p.y += (p.vy + Math.sin(p.life * 1.1 + p.seed * 8) * 10) * dt;
    p.life += dt;
    return p.x < w + 30 && p.y < h + 30;
  },
  draw: (ctx, p) => {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.sin(p.life + p.seed * 5) * 0.8);
    ctx.fillStyle = p.seed > 0.7 ? "rgba(224, 164, 0, 0.45)" : "rgba(64, 140, 60, 0.4)";
    ctx.beginPath();
    ctx.moveTo(-p.size, 0);
    ctx.quadraticCurveTo(0, -p.size * 0.8, p.size, 0);
    ctx.quadraticCurveTo(0, p.size * 0.8, -p.size, 0);
    ctx.fill();
    ctx.restore();
  },
};

function Ambient() {
  return (
    <>
      <div className="sp-rays" />
      <ParticleCanvas spec={leaves} />
    </>
  );
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("оранжерея", "seed"),
    Poster: makePoster("leaf", undefined, 2),
    Ambient,
    CompletionEffect: makeCompletion("sprout", { download: "Выросло!", import: "Оранжерея пополнилась" }, "❀"),
  },
};
export default module;
