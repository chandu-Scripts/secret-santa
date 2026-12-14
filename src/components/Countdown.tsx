"use client";

import { useEffect, useState } from "react";

export default function Countdown({ to, compact = false }: { to: string; compact?: boolean }) {
  const target = new Date(to).getTime();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const diff = Math.max(0, target - now);
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff / 3_600_000) % 24);
  const m = Math.floor((diff / 60_000) % 60);
  const s = Math.floor((diff / 1000) % 60);
  const when = new Date(to).toLocaleString(undefined, { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

  if (diff === 0) {
    return <p className="text-center font-semibold text-[var(--accent)]">🎉 It&apos;s reveal time! Waiting for the admin to reveal everyone.</p>;
  }
  return (
    <div className="text-center">
      {!compact && <p className="label mb-3">Reveal day countdown</p>}
      <div className="grid grid-cols-4 gap-2">
        {[
          [d, "days"],
          [h, "hours"],
          [m, "mins"],
          [s, "secs"],
        ].map(([v, l]) => (
          <div key={l as string} className="rounded-2xl border border-[var(--border)] bg-black/20 py-3">
            <div className="font-display text-3xl font-bold tabular-nums">{String(v).padStart(2, "0")}</div>
            <div className="text-[0.7rem] uppercase tracking-widest text-[var(--muted)]">{l}</div>
          </div>
        ))}
      </div>
      <p className="mt-3 text-sm text-[var(--muted)]">{when}</p>
    </div>
  );
}
