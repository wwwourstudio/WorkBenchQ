import React, { useEffect, useRef } from 'react';

/*
 * One short, quiet confetti burst for a kernel discovery: muted greys plus the warm and sage
 * highlight families from src/index.css, about two seconds, then the canvas goes idle.
 * Skipped entirely when the user prefers reduced motion.
 */

const COLORS = ['#d2d4da', '#9499a8', '#6b7080', '#a8836f', '#8fae9c', '#c9b8a8'];

interface Piece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  rot: number;
  vr: number;
  color: string;
}

export const KernelConfetti: React.FC<{ burstKey: string }> = ({ burstKey }) => {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      canvas.width = window.innerWidth * dpr;
      canvas.height = window.innerHeight * dpr;
    };
    resize();
    window.addEventListener('resize', resize);

    // Two small bursts from the top corners of the dialog area, angled outward and up, so the
    // pieces fall beside the card rather than across its text.
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight * 0.14;
    const spread = Math.min(260, window.innerWidth * 0.36);
    const pieces: Piece[] = Array.from({ length: 72 }, (_, i) => {
      const side = i % 2 === 0 ? -1 : 1;
      const angle = -Math.PI / 2 + side * (0.25 + Math.random() * 0.75);
      const speed = 4 + Math.random() * 6;
      return {
        x: cx + side * spread + (Math.random() - 0.5) * 30,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: 4 + Math.random() * 4,
        h: 7 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.25,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      };
    });

    const DURATION = 2200;
    const start = performance.now();
    let raf = 0;
    const frame = (t: number) => {
      const elapsed = t - start;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      const fade = Math.max(0, 1 - Math.max(0, elapsed - DURATION * 0.55) / (DURATION * 0.45));
      for (const p of pieces) {
        p.vy += 0.16;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
        ctx.restore();
      }
      if (elapsed < DURATION) raf = requestAnimationFrame(frame);
      else ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [burstKey]);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[61] h-full w-full" />;
};
