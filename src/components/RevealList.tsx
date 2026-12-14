"use client";

export default function RevealList({ list, me }: { list: { santa: string; giftee: string }[]; me?: string }) {
  return (
    <ul className="space-y-2">
      {list.map((p, i) => {
        const mine = me && (p.santa === me || p.giftee === me);
        return (
          <li
            key={i}
            className={`reveal-item flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 ${
              mine ? "border-[var(--accent)] bg-[color-mix(in_srgb,var(--accent)_14%,transparent)]" : "border-[var(--border)] bg-black/20"
            }`}
            style={{ animationDelay: `${i * 0.35}s` }}
          >
            <span className="min-w-0 truncate font-semibold">🎅 {p.santa}</span>
            <span className="shrink-0 text-[var(--accent)]" aria-label="was Santa for">
              ➜
            </span>
            <span className="min-w-0 truncate text-right font-display text-lg">{p.giftee} 🎁</span>
          </li>
        );
      })}
    </ul>
  );
}
