"use client";

import { useEffect, useRef } from "react";

function Snow() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    type Flake = { x: number; y: number; r: number; vy: number; vx: number; phase: number; a: number };
    let flakes: Flake[] = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(Math.min(110, (w * h) / 9000));
      flakes = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        r: 0.8 + Math.random() * 2.6,
        vy: 0.25 + Math.random() * 0.9,
        vx: -0.2 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        a: 0.35 + Math.random() * 0.6,
      }));
    };
    const snow = getComputedStyle(document.documentElement).getPropertyValue("--snow").trim() || "255,255,255";
    const tick = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      for (const f of flakes) {
        f.y += f.vy;
        f.x += f.vx + Math.sin(t / 1400 + f.phase) * 0.35;
        if (f.y > h + 5) {
          f.y = -5;
          f.x = Math.random() * w;
        }
        if (f.x > w + 5) f.x = -5;
        if (f.x < -5) f.x = w + 5;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${snow},${f.a})`;
        ctx.fill();
      }
      raf = requestAnimationFrame(tick);
    };
    resize();
    window.addEventListener("resize", resize);
    if (reduce) tick(0);
    else raf = requestAnimationFrame(tick);
    if (reduce) cancelAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);
  return <canvas ref={ref} aria-hidden className="pointer-events-none fixed inset-0 z-0" />;
}

function Lights() {
  return (
    <div className="lights" aria-hidden>
      {Array.from({ length: 18 }, (_, i) => (
        <span key={i} className="bulb" />
      ))}
    </div>
  );
}

function Treeline() {
  // Simple pine silhouettes along the bottom edge.
  const trees = [
    [0, 70], [60, 95], [110, 60], [170, 85], [230, 70], [300, 100], [360, 65], [420, 90], [490, 75],
    [560, 105], [620, 68], [690, 92], [750, 72], [820, 98], [880, 64], [950, 88], [1010, 76],
  ];
  return (
    <svg className="treeline" viewBox="0 0 1060 110" preserveAspectRatio="none" aria-hidden>
      <g fill="currentColor">
        {trees.map(([x, hgt], i) => (
          <polygon key={i} points={`${x},110 ${x + 30},${110 - hgt} ${x + 60},110`} />
        ))}
        <rect x="0" y="100" width="1060" height="10" />
      </g>
    </svg>
  );
}

function ServiceWorker() {
  useEffect(() => {
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}

export default function Decor() {
  return (
    <>
      <Snow />
      <Lights />
      <Treeline />
      <ServiceWorker />
    </>
  );
}
