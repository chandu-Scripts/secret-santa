"use client";

import { useEffect, useMemo, useRef, useState } from "react";

const ROW = 72;

function seededRandom(text: string) {
  let seed = 2166136261;
  for (const ch of text) seed = Math.imul(seed ^ ch.charCodeAt(0), 16777619);
  seed ^= Date.now() & 0xffff; // a fresh look each spin; the result itself never changes
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Slot-machine reel. It only animates: the result always comes from the server. */
export default function SlotReel({
  names,
  result,
  onDone,
}: {
  names: string[];
  result: string | null; // null = idle
  onDone?: () => void;
}) {
  const [offset, setOffset] = useState(0);
  const [animating, setAnimating] = useState(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  // Key on the names themselves, not the array object, so a background
  // refresh of the same list never restarts the reel.
  const namesKey = names.join("\u0000");
  const pool = useMemo(() => (namesKey ? namesKey.split("\u0000") : ["🎁"]), [namesKey]);

  const strip = useMemo(() => {
    if (!result) return [pool[pool.length - 1], ...pool, ...pool].slice(0, Math.max(3, pool.length + 2));
    // Pseudo-random order seeded from the result, so renders stay stable.
    const rand = seededRandom(result + pool.join("|"));
    const items: string[] = [];
    let last = "";
    for (let i = 0; i < 44; i++) {
      let n = pool[Math.floor(rand() * pool.length)];
      if (n === last && pool.length > 1) n = pool[(pool.indexOf(n) + 1) % pool.length];
      items.push(n);
      last = n;
    }
    // final row in the middle of the window, with one name above and below it
    const others = pool.filter((n) => n !== result);
    const after = others.length ? others[Math.floor(rand() * others.length)] : result;
    items.push(result, after);
    return items;
  }, [pool, result]);

  useEffect(() => {
    if (!result) return;
    const target = (strip.length - 2) * ROW - ROW; // put result in the middle row
    let inner = 0;
    const id = requestAnimationFrame(() => {
      setAnimating(false);
      setOffset(0);
      inner = requestAnimationFrame(() => {
        setAnimating(true);
        setOffset(target);
      });
    });
    const t = window.setTimeout(() => done.current?.(), 5200);
    return () => {
      cancelAnimationFrame(id);
      cancelAnimationFrame(inner);
      window.clearTimeout(t);
    };
  }, [result, strip]);

  return (
    <div className="reel-frame">
      <div className="reel-window">
        <div className="reel-marker" />
        <div
          style={{
            transform: `translateY(${-offset}px)`,
            transition: animating ? "transform 5s cubic-bezier(0.12, 0.72, 0.06, 1)" : "none",
          }}
        >
          {strip.map((n, i) => (
            <div key={i} className="reel-item font-display">
              {n}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
