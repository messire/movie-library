import "@fontsource/russo-one/latin-400.css";
import "@fontsource/russo-one/cyrillic-400.css";
import "@fontsource/exo-2/latin-400.css";
import "@fontsource/exo-2/cyrillic-400.css";
import "@fontsource/exo-2/latin-600.css";
import "@fontsource/exo-2/cyrillic-600.css";
import "@fontsource/jetbrains-mono/latin-400.css";
import "@fontsource/jetbrains-mono/cyrillic-400.css";
import "./cyberpunk.css";
import { ParticleCanvas, rand, type ParticleSpec } from "../fx/ParticleCanvas";
import { makeBrand, makeCompletion, makePoster } from "../fx/renderers";
import type { ThemeModule } from "../types";

// Data packets running along thin vertical conduits.
const streams: ParticleSpec = {
  opacity: 0.5,
  count: (w) => Math.round(w / 60),
  spawn: (w, h, initial) => {
    const lane = Math.floor(rand(0, w / 48)) * 48 + 24;
    return { x: lane, y: initial ? rand(-h, h) : rand(-200, -20), vx: 0, vy: rand(60, 180), size: rand(30, 90), life: 0, seed: Math.random() };
  },
  draw: (ctx, p) => {
    const g = ctx.createLinearGradient(p.x, p.y - p.size, p.x, p.y);
    const c = p.seed > 0.8 ? "255, 43, 214" : "0, 229, 255";
    g.addColorStop(0, `rgba(${c}, 0)`);
    g.addColorStop(1, `rgba(${c}, 0.55)`);
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - p.size);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = `rgba(${c}, 0.9)`;
    ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
  },
};

function Ambient() {
  return <ParticleCanvas spec={streams} />;
}

const module: ThemeModule = {
  renderers: {
    Brand: makeBrand("архив данных"),
    Poster: makePoster("hud", (m) => `ID:${m.id.toString(16).toUpperCase().padStart(4, "0")}`, 4),
    Ambient,
    CompletionEffect: makeCompletion("hud", { download: "Синхронизация завершена", import: "Архив пополнен" }, "◆"),
  },
};
export default module;
