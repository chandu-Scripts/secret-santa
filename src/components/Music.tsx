"use client";

import { useEffect, useRef, useState } from "react";
import { MusicController, type Sound, type Store } from "@/lib/music";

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

/** Plays the tune with Web Audio. stop() really silences everything. */
function createSound(): Sound {
  let ctx: AudioContext | null = null;
  let master: GainNode | null = null;
  let timer: number | null = null;
  let oscillators: OscillatorNode[] = [];
  let generation = 0;
  const beat = 0.32;

  const play = () => {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx) ctx = new AC();
    const c = ctx;
    void c.resume(); // inside a tap, so phones allow it
    master?.disconnect();
    master = c.createGain();
    master.gain.value = 0.08;
    master.connect(c.destination);
    const out = master;
    const gen = ++generation;

    const bell = (freq: number, start: number, dur: number) => {
      for (const [mult, gain] of [[1, 1], [2, 0.35], [3.01, 0.12]] as const) {
        const o = c.createOscillator();
        const g = c.createGain();
        o.type = mult === 1 ? "triangle" : "sine";
        o.frequency.value = freq * mult;
        g.gain.setValueAtTime(0, start);
        g.gain.linearRampToValueAtTime(gain, start + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, start + Math.max(0.25, dur * 1.4));
        o.connect(g).connect(out);
        o.start(start);
        o.stop(start + Math.max(0.3, dur * 1.5));
        oscillators.push(o);
        o.onended = () => {
          oscillators = oscillators.filter((x) => x !== o);
        };
      }
    };

    const playLoop = () => {
      if (gen !== generation) return;
      let t = c.currentTime + 0.05;
      for (const [note, beats] of VERSE) {
        const dur = beats * beat;
        if (note) bell(N[note], t, dur);
        t += dur;
      }
      timer = window.setTimeout(playLoop, (t - c.currentTime) * 1000);
    };
    playLoop();
  };

  const stop = () => {
    generation++; // any pending loop sees this and stops
    if (timer) window.clearTimeout(timer);
    timer = null;
    for (const o of oscillators) {
      try {
        o.stop();
      } catch {}
    }
    oscillators = [];
    master?.disconnect();
    master = null;
    if (ctx && ctx.state === "running") void ctx.suspend();
  };

  return { play, stop };
}

const store: Store = {
  get: () => {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  set: (v) => {
    try {
      localStorage.setItem(KEY, v);
    } catch {}
  },
};

/**
 * Music is on by default and starts on the first tap anywhere (phones block
 * sound before that). The Music button turns it off and on; off is remembered.
 */
export default function Music() {
  const [on, setOn] = useState(true);
  const ctl = useRef<MusicController | null>(null);

  useEffect(() => {
    const m = new MusicController(createSound(), store);
    ctl.current = m;
    const sync = window.setTimeout(() => setOn(m.on), 0);

    const onGesture = (e: Event) => {
      // taps on the Music button are handled only by the button
      if ((e.target as Element | null)?.closest?.("[data-music-toggle]")) return;
      remove();
      m.pageGesture();
    };
    // click and keydown count as a real user action for audio on phones
    const events = ["click", "keydown"] as const;
    const remove = () => events.forEach((ev) => window.removeEventListener(ev, onGesture, true));
    events.forEach((ev) => window.addEventListener(ev, onGesture, true));

    return () => {
      window.clearTimeout(sync);
      remove();
      m.dispose();
      ctl.current = null;
    };
  }, []);

  return (
    <button
      type="button"
      data-music-toggle
      onClick={(e) => {
        e.stopPropagation();
        const m = ctl.current;
        if (m) setOn(m.toggle());
      }}
      className="btn btn-ghost music-toggle !px-3 !py-2 text-sm"
      aria-pressed={on}
      aria-label={on ? "Turn music off" : "Turn music on"}
    >
      <span aria-hidden>{on ? "🔔" : "🔕"}</span>
      <span>{on ? "Music on" : "Music off"}</span>
    </button>
  );
}
