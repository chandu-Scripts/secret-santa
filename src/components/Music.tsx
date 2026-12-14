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

const KEY = "ss-music"; // "off" only when the person turned it off on this device

type Player = { ctx: AudioContext; master: GainNode; timer: number | null; stopped: boolean };

function startPlayer(existing: AudioContext | null): Player {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = existing ?? new AC();
  void ctx.resume(); // must run inside a tap or key press, phones block sound before that
  const master = ctx.createGain();
  master.gain.value = 0.08;
  master.connect(ctx.destination);
  const player: Player = { ctx, master, timer: null, stopped: false };
  const beat = 0.32;

  const bell = (freq: number, start: number, dur: number) => {
    for (const [mult, gain] of [[1, 1], [2, 0.35], [3.01, 0.12]] as const) {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = mult === 1 ? "triangle" : "sine";
      o.frequency.value = freq * mult;
      g.gain.setValueAtTime(0, start);
      g.gain.linearRampToValueAtTime(gain, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.25, dur * 1.4));
      o.connect(g).connect(master);
      o.start(start);
      o.stop(start + Math.max(0.3, dur * 1.5));
    }
  };

  const playLoop = () => {
    if (player.stopped) return;
    let t = ctx.currentTime + 0.05;
    for (const [note, beats] of VERSE) {
      const dur = beats * beat;
      if (note) bell(N[note], t, dur);
      t += dur;
    }
    player.timer = window.setTimeout(playLoop, (t - ctx.currentTime) * 1000);
  };
  playLoop();
  return player;
}

function stopPlayer(p: Player) {
  p.stopped = true;
  if (p.timer) window.clearTimeout(p.timer);
  p.master.gain.setTargetAtTime(0, p.ctx.currentTime, 0.05);
  window.setTimeout(() => p.master.disconnect(), 300);
}

/**
 * Music is on by default. Browsers only allow sound after the first tap or key
 * press, so it starts then. Turning it off is remembered on this device.
 */
export default function Music() {
  const [on, setOn] = useState(true);
  const ctxRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<Player | null>(null);

  useEffect(() => {
    let off = false;
    try {
      off = localStorage.getItem(KEY) === "off";
    } catch {}
    const sync = window.setTimeout(() => setOn(!off), 0);
    if (off) return () => window.clearTimeout(sync);

    const firstGesture = (e: Event) => {
      // the toggle button handles its own taps
      if ((e.target as Element | null)?.closest?.("[data-music-toggle]")) return;
      remove();
      if (playerRef.current) return;
      try {
        if (localStorage.getItem(KEY) === "off") return;
      } catch {}
      playerRef.current = startPlayer(ctxRef.current);
      ctxRef.current = playerRef.current.ctx;
    };
    const events = ["pointerdown", "keydown", "touchend"] as const;
    const remove = () => events.forEach((ev) => window.removeEventListener(ev, firstGesture, true));
    events.forEach((ev) => window.addEventListener(ev, firstGesture, true));
    return () => {
      window.clearTimeout(sync);
      remove();
    };
  }, []);

  useEffect(
    () => () => {
      if (playerRef.current) stopPlayer(playerRef.current);
      playerRef.current = null;
    },
    [],
  );

  const toggle = () => {
    const next = !on;
    setOn(next);
    try {
      localStorage.setItem(KEY, next ? "on" : "off");
    } catch {}
    if (next) {
      if (!playerRef.current) {
        playerRef.current = startPlayer(ctxRef.current);
        ctxRef.current = playerRef.current.ctx;
      }
    } else if (playerRef.current) {
      stopPlayer(playerRef.current);
      playerRef.current = null;
    }
  };

  return (
    <button
      type="button"
      data-music-toggle
      onClick={toggle}
      className="btn btn-ghost music-toggle !px-3 !py-2 text-sm"
      aria-pressed={on}
      aria-label={on ? "Turn music off" : "Turn music on"}
    >
      <span aria-hidden>{on ? "🔔" : "🔕"}</span>
      <span>{on ? "Music on" : "Music off"}</span>
    </button>
  );
}
