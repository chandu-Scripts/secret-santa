"use client";

import { useEffect, useRef, useState } from "react";

// "Jingle Bells" (public domain), played with the Web Audio API so no audio file is needed.
// [note, beats]; 0 = rest
const N: Record<string, number> = {
  C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99,
};
const VERSE: [string | 0, number][] = [
  ["E5", 1], ["E5", 1], ["E5", 2], ["E5", 1], ["E5", 1], ["E5", 2],
  ["E5", 1], ["G5", 1], ["C5", 1.5], ["D5", 0.5], ["E5", 4],
  ["F5", 1], ["F5", 1], ["F5", 1.5], ["F5", 0.5], ["F5", 1], ["E5", 1], ["E5", 1], ["E5", 0.5], ["E5", 0.5],
  ["E5", 1], ["D5", 1], ["D5", 1], ["E5", 1], ["D5", 2], ["G5", 2],
  ["E5", 1], ["E5", 1], ["E5", 2], ["E5", 1], ["E5", 1], ["E5", 2],
  ["E5", 1], ["G5", 1], ["C5", 1.5], ["D5", 0.5], ["E5", 4],
  ["F5", 1], ["F5", 1], ["F5", 1.5], ["F5", 0.5], ["F5", 1], ["E5", 1], ["E5", 1], ["E5", 0.5], ["E5", 0.5],
  ["G5", 1], ["G5", 1], ["F5", 1], ["D5", 1], ["C5", 4], [0, 2],
];

export default function Music() {
  const [on, setOn] = useState(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => {
    if (!on) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = ctxRef.current ?? new AC();
    ctxRef.current = ctx;
    ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.08;
    master.connect(ctx.destination);
    const beat = 0.32;
    let stopped = false;

    const bell = (freq: number, start: number, dur: number) => {
      const f = freq;
      for (const [mult, gain] of [[1, 1], [2, 0.35], [3.01, 0.12]] as const) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = mult === 1 ? "triangle" : "sine";
        o.frequency.value = f * mult;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(gain, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.25, dur * 1.4));
        o.connect(g).connect(master);
        o.start(start);
        o.stop(start + Math.max(0.3, dur * 1.5));
      }
    };

    const playLoop = () => {
      if (stopped) return;
      let t = ctx.currentTime + 0.05;
      for (const [note, beats] of VERSE) {
        const dur = beats * beat;
        if (note) bell(N[note], t, dur);
        t += dur;
      }
      const total = (t - ctx.currentTime) * 1000;
      timer.current = window.setTimeout(playLoop, total);
    };
    playLoop();

    return () => {
      stopped = true;
      if (timer.current) window.clearTimeout(timer.current);
      master.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      window.setTimeout(() => master.disconnect(), 300);
    };
  }, [on]);

  return (
    <button
      type="button"
      onClick={() => setOn((v) => !v)}
      className="btn btn-ghost !px-3 !py-2 text-sm"
      aria-pressed={on}
      aria-label={on ? "Turn music off" : "Turn music on"}
    >
      <span aria-hidden>{on ? "🔔" : "🔕"}</span>
      <span>{on ? "Music on" : "Music"}</span>
    </button>
  );
}
