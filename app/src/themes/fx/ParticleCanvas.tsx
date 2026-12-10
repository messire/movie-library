// A small canvas loop for ambient effects. It draws at most ~30 frames a second, scales to the
// window, and stops its frame loop and listeners on unmount (theme switch, motion off, hidden
// window — MotionLayer unmounts ambient in all of those cases).
import { useEffect, useRef } from "react";

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  seed: number;
}

export interface ParticleSpec {
  count: (w: number, h: number) => number;
  spawn: (w: number, h: number, initial: boolean) => Particle;
  /** Advance one particle; return false to respawn it. dt in seconds. */
  step?: (p: Particle, dt: number, w: number, h: number, t: number) => boolean;
  draw: (ctx: CanvasRenderingContext2D, p: Particle, t: number) => void;
  /** Canvas-wide opacity. */
  opacity?: number;
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function defaultStep(p: Particle, dt: number, w: number, h: number) {
  p.x += p.vx * dt;
  p.y += p.vy * dt;
  p.life += dt;
  return p.x > -40 && p.x < w + 40 && p.y > -40 && p.y < h + 40;
}

export function ParticleCanvas({ spec, className }: { spec: ParticleSpec; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext?.("2d");
    if (!canvas || !ctx) return;
    let w = 0;
    let h = 0;
    let particles: Particle[] = [];
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = spec.count(w, h);
      particles = Array.from({ length: n }, () => spec.spawn(w, h, true));
    };
    resize();
    window.addEventListener("resize", resize);
    let raf = 0;
    let last = performance.now();
    const start = last;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = (now - last) / 1000;
      if (dt < 1 / 30) return;
      last = now;
      const t = (now - start) / 1000;
      ctx.clearRect(0, 0, w, h);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const alive = (spec.step ?? defaultStep)(p, Math.min(dt, 0.1), w, h, t);
        if (!alive) particles[i] = spec.spawn(w, h, false);
        spec.draw(ctx, particles[i], t);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [spec]);
  return <canvas ref={ref} className={className ? `fx-canvas ${className}` : "fx-canvas"} style={{ opacity: spec.opacity ?? 1 }} />;
}
