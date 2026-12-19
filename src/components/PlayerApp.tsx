"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import confetti from "canvas-confetti";
import { api, applyTheme, friendly } from "@/lib/client";
import { reelResult, showGiftCard, type LocalSpin } from "@/lib/player";
import { extractCode } from "@/lib/code";
import SlotReel from "./SlotReel";
import Countdown from "./Countdown";
import Messages from "./Messages";
import RevealList from "./RevealList";

type MemberState = {
  me: string;
  status: "setup" | "drawn" | "revealed";
  reveal_at: string | null;
  theme: string;
  budget: string | null;
  group_name: string;
  is_admin: boolean;
  names: string[];
  can_spin: boolean;
  spun: boolean;
  giftee: string | null;
  has_santa: boolean;
  reveal: { santa: string; giftee: string }[] | null;
};

type PublicInfo = { admin_ready: boolean; status: string; theme: string; group_name: string };

function burst() {
  const colors = ["#e3b04b", "#f8dd94", "#c9363f", "#67c793", "#ffffff"];
  const end = Date.now() + 1200;
  confetti({ particleCount: 140, spread: 90, origin: { y: 0.55 }, colors, scalar: 1.1 });
  const frame = () => {
    confetti({ particleCount: 4, angle: 60, spread: 60, origin: { x: 0 }, colors });
    confetti({ particleCount: 4, angle: 120, spread: 60, origin: { x: 1 }, colors });
    if (Date.now() < end) requestAnimationFrame(frame);
  };
  frame();
}

function Login({ info, onLogin }: { info: PublicInfo | null; onLogin: () => void }) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr("");
    const r = await api("/api/login", { code });
    setBusy(false);
    if (!r.ok) return setErr(friendly(r.data.error));
    onLogin();
  };

  return (
    <div className="mx-auto flex min-h-[80dvh] max-w-md flex-col justify-center gap-6">
      <div className="text-center fade-up">
        <div className="float mb-3 text-6xl" aria-hidden>
          🎅
        </div>
        <p className="label mb-2">{info?.group_name ?? "Secret Santa"}</p>
        <h1 className="font-display text-5xl font-semibold leading-tight">
          <span className="foil">Secret Santa</span>
        </h1>
        <p className="mt-3 text-[var(--muted)]">Enter the 6-letter code your organiser sent you.</p>
      </div>
      <form onSubmit={submit} className="card space-y-4 p-6 fade-up" style={{ animationDelay: "0.1s" }}>
        <input
          className="input code-input"
          inputMode="text"
          autoCapitalize="characters"
          autoComplete="one-time-code"
          autoCorrect="off"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(extractCode(e.target.value))}
          placeholder="••••••"
          aria-label="Your code"
        />
        <button className="btn btn-primary w-full text-lg" disabled={busy || code.length !== 6}>
          {busy ? "Checking..." : "Let me in 🎄"}
        </button>
        {err && <p className="text-center text-sm text-[var(--festive-2)]">{err}</p>}
        <p className="text-center text-xs text-[var(--muted)]">
          Your code works in one browser only. Open this page in the same app every time.
        </p>
      </form>
      {info && !info.admin_ready && (
        <p className="text-center text-sm text-[var(--muted)]">
          First time here?{" "}
          <Link href="/admin" className="font-semibold text-[var(--accent)] underline">
            Set up the group as admin
          </Link>
        </p>
      )}
      {info?.admin_ready && (
        <p className="text-center text-xs text-[var(--muted)]">
          <Link href="/admin" className="underline opacity-70">
            Organiser login
          </Link>
        </p>
      )}
    </div>
  );
}

function GiftCard({ name, budget }: { name: string; budget: string | null }) {
  return (
    <div className="gift-card card overflow-hidden p-0">
      <div className="ribbon-v" />
      <div className="ribbon-h" />
      <div className="relative z-10 m-6 rounded-2xl bg-[var(--bg-2)]/85 px-5 py-8 text-center shadow-2xl backdrop-blur">
        <p className="label mb-2">You are the Secret Santa for</p>
        <p className="font-display break-words text-5xl font-semibold leading-tight">
          <span className="foil">{name}</span>
        </p>
        <p className="mt-4 text-sm text-[var(--muted)]">Shh... keep it a secret 🤫</p>
        {budget && <p className="mt-2 chip chip-gold">Budget: {budget}</p>}
      </div>
    </div>
  );
}

export default function PlayerApp() {
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [state, setState] = useState<MemberState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loggedOut, setLoggedOut] = useState(false);
  const [localSpin, setLocalSpin] = useState<LocalSpin | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [err, setErr] = useState("");
  const [netErr, setNetErr] = useState("");
  const meRef = useRef<string | null>(null);

  // Forget everything about the previous person (spin, reveal, errors).
  const resetMember = useCallback(() => {
    meRef.current = null;
    setLocalSpin(null);
    setRevealed(false);
    setErr("");
  }, []);

  const load = useCallback(async () => {
    const r = await api<MemberState>("/api/me");
    if (r.ok || r.status === 401) setNetErr("");
    if (r.status === 401) {
      resetMember();
      setLoggedOut(true);
      setState(null);
      const p = await api<PublicInfo>("/api/public");
      if (p.ok) {
        setInfo(p.data);
        applyTheme(p.data.theme);
      }
    } else if (r.ok) {
      if (meRef.current !== r.data.me) resetMember();
      meRef.current = r.data.me;
      setLoggedOut(false);
      setState(r.data);
      applyTheme(r.data.theme);
    } else {
      // Network trouble or a server problem is never a log out: keep whatever
      // is on screen (or show the retry card) and try again later.
      setNetErr(friendly(r.data.error));
    }
    setLoading(false);
  }, [resetMember]);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    // refresh every 30s so "waiting" screens notice the draw / reveal
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 30_000);
    // come back to the page or get the network back: refresh straight away
    const again = () => {
      if (document.visibilityState === "visible") load();
    };
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load]);

  const spin = async () => {
    setErr("");
    const owner = state?.me;
    const r = await api<{ giftee: string }>("/api/spin", {});
    if (!r.ok) return setErr(friendly(r.data.error));
    if (owner) setLocalSpin({ owner, giftee: r.data.giftee });
  };

  const onSpinDone = useCallback(() => {
    setRevealed(true);
    burst();
    load();
  }, [load]);

  const logout = async () => {
    await api("/api/logout", {});
    resetMember();
    setState(null);
    setLoggedOut(true);
    load();
  };

  if (loading) {
    return (
      <div className="flex min-h-[80dvh] items-center justify-center">
        <div className="float text-5xl" aria-label="Loading">
          🎁
        </div>
      </div>
    );
  }

  if (!loggedOut && !state) {
    // Not logged out, just could not reach the server yet.
    return (
      <div className="mx-auto flex min-h-[80dvh] max-w-md flex-col items-center justify-center gap-4 text-center">
        <div className="float text-5xl" aria-hidden>
          📡
        </div>
        <p className="font-display text-2xl">Can&apos;t connect right now</p>
        <p className="text-sm text-[var(--muted)]">{netErr || friendly("offline")}</p>
        <button type="button" className="btn btn-primary" onClick={load}>
          Try again
        </button>
      </div>
    );
  }

  if (loggedOut || !state) {
    return (
      <>
        <Login
          info={info}
          onLogin={() => {
            resetMember();
            load();
          }}
        />
        {err && <p className="text-center text-sm text-[var(--festive-2)]">{err}</p>}
      </>
    );
  }

  const spinResult = reelResult(state.me, localSpin);
  const showGift = showGiftCard(state, localSpin, revealed);

  return (
    <div className="mx-auto max-w-md space-y-5 pb-28">
      <header className="flex items-center justify-between gap-3 pt-6">
        <div className="min-w-0">
          <p className="label">{state.group_name}</p>
          <h1 className="font-display truncate text-2xl">Hi {state.me} 👋</h1>
        </div>
        <div className="flex shrink-0 gap-2">
          <button type="button" className="btn btn-ghost !px-3 !py-2 text-sm" onClick={logout}>
            Log out
          </button>
        </div>
      </header>

      {state.status === "setup" && (
        <section className="card p-8 text-center fade-up">
          <div className="float mb-4 text-6xl" aria-hidden>
            🎄
          </div>
          <h2 className="font-display text-3xl">Waiting for the draw</h2>
          <p className="mt-2 text-[var(--muted)]">Waiting for admin to start the draw. Keep this page handy, it updates by itself.</p>
        </section>
      )}

      {state.status !== "setup" && state.can_spin && !showGift && (
        <section className="card space-y-5 p-6 text-center fade-up">
          <div>
            <p className="label mb-1">The draw is done</p>
            <h2 className="font-display text-3xl">Who will you gift?</h2>
          </div>
          <SlotReel names={state.names} result={spinResult} onDone={onSpinDone} />
          {!spinResult && (
            <button type="button" onClick={spin} className="btn btn-primary w-full py-4 text-xl">
              🎰 Spin
            </button>
          )}
          {spinResult && !revealed && <p className="text-[var(--muted)]">Spinning...</p>}
        </section>
      )}

      {showGift && <GiftCard name={state.giftee!} budget={state.budget} />}

      {netErr && <p className="text-center text-sm text-[var(--muted)]">{netErr}</p>}
      {err && <p className="text-center text-sm text-[var(--festive-2)]">{err}</p>}

      {state.status === "drawn" && state.reveal_at && (
        <section className="card p-5 fade-up">
          <Countdown to={state.reveal_at} />
        </section>
      )}

      {state.status === "revealed" && state.reveal && (
        <section className="card p-5 fade-up">
          <p className="label mb-1 text-center">The big reveal</p>
          <h2 className="font-display mb-4 text-center text-3xl">
            <span className="foil">Who was whose Santa</span>
          </h2>
          <RevealList list={state.reveal} me={state.me} />
        </section>
      )}

      {state.status !== "setup" && (state.has_santa || state.spun) && <Messages giftee={state.spun ? state.giftee : null} />}

      {state.is_admin && (
        <p className="text-center text-sm">
          <Link href="/admin" className="text-[var(--accent)] underline">
            Open admin page
          </Link>
        </p>
      )}
    </div>
  );
}
