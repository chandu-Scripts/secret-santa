"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { THEMES, api, applyTheme, friendly } from "@/lib/client";
import Countdown from "./Countdown";
import RevealList from "./RevealList";

type Member = { id: string; name: string; code: string; is_admin: boolean; logged_in: boolean; device_locked: boolean; spun: boolean; last_seen_at: string | null };
type AdminState = {
  status: "setup" | "drawn" | "revealed";
  reveal_at: string | null;
  drawn_at: string | null;
  theme: string;
  budget: string | null;
  group_name: string;
  admin_member_id: string;
  members: Member[];
  exclusions: { a: string; b: string }[];
  reveal: { santa: string; giftee: string }[] | null;
};

function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function SetupOrLogin({ ready, onDone }: { ready: boolean; onDone: () => void }) {
  const [name, setName] = useState("");
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!ready && pin !== pin2) return setErr("The two PINs don't match.");
    setBusy(true);
    const r = ready ? await api("/api/admin/login", { pin }) : await api("/api/admin/setup", { name, pin });
    setBusy(false);
    if (!r.ok) return setErr(friendly(r.data.error));
    onDone();
  };

  return (
    <div className="mx-auto flex min-h-[80dvh] max-w-md flex-col justify-center gap-6">
      <div className="text-center fade-up">
        <div className="float mb-3 text-6xl" aria-hidden>
          🧑‍🎄
        </div>
        <p className="label mb-2">Organiser</p>
        <h1 className="font-display text-4xl">
          <span className="foil">{ready ? "Admin login" : "Set up your group"}</span>
        </h1>
        {!ready && <p className="mt-3 text-[var(--muted)]">You&apos;ll be the admin and also play like everyone else. Choose a PIN you&apos;ll remember (6+ characters).</p>}
      </div>
      <form onSubmit={submit} className="card space-y-3 p-6 fade-up">
        {!ready && <input className="input" placeholder="Your name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />}
        <input className="input" type="password" placeholder="Admin PIN" value={pin} autoComplete={ready ? "current-password" : "new-password"} onChange={(e) => setPin(e.target.value)} />
        {!ready && <input className="input" type="password" placeholder="Repeat PIN" value={pin2} autoComplete="new-password" onChange={(e) => setPin2(e.target.value)} />}
        <button className="btn btn-primary w-full" disabled={busy || pin.length < (ready ? 1 : 6) || (!ready && !name.trim())}>
          {busy ? "Please wait..." : ready ? "Log in" : "Create group"}
        </button>
        {err && <p className="text-center text-sm text-[var(--festive-2)]">{err}</p>}
      </form>
      <p className="text-center text-sm">
        <Link href="/" className="text-[var(--muted)] underline">
          Back to player page
        </Link>
      </p>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-ghost !px-3 !py-1.5 text-xs"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        } catch {}
      }}
    >
      {done ? "Copied ✓" : "Copy"}
    </button>
  );
}

export default function AdminApp() {
  const [ready, setReady] = useState<boolean | null>(null);
  const [state, setState] = useState<AdminState | null>(null);
  const [needLogin, setNeedLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [newName, setNewName] = useState("");
  const [exA, setExA] = useState("");
  const [exB, setExB] = useState("");
  const [revealInput, setRevealInput] = useState("");
  const [budget, setBudget] = useState("");
  const [groupName, setGroupName] = useState("");
  const [origin, setOrigin] = useState("");
  const [delText, setDelText] = useState("");

  const load = useCallback(async () => {
    const r = await api<AdminState>("/api/admin");
    if (r.status === 401) {
      const p = await api<{ admin_ready: boolean; theme: string }>("/api/public");
      if (p.ok) {
        setReady(p.data.admin_ready);
        applyTheme(p.data.theme);
      } else setMsg({ text: friendly(p.data.error), bad: true });
      setNeedLogin(true);
      setState(null);
      return;
    }
    if (!r.ok) return setMsg({ text: friendly(r.data.error), bad: true });
    setNeedLogin(false);
    setState(r.data);
    applyTheme(r.data.theme);
    setRevealInput(toLocalInput(r.data.reveal_at));
    setBudget(r.data.budget ?? "");
    setGroupName(r.data.group_name);
  }, []);

  useEffect(() => {
    const first = window.setTimeout(() => {
      setOrigin(window.location.origin);
      load();
    }, 0);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 20_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [load]);

  const act = async (body: Record<string, unknown>, okText?: string) => {
    setBusy(true);
    setMsg(null);
    const r = await api("/api/admin", body);
    setBusy(false);
    if (!r.ok) {
      setMsg({ text: r.data.message || friendly(r.data.error), bad: true });
      if (r.status === 401) load();
      return false;
    }
    if (okText) setMsg({ text: okText });
    await load();
    return true;
  };

  const nameOf = useMemo(() => new Map((state?.members ?? []).map((m) => [m.id, m.name])), [state]);

  if (needLogin && ready !== null) return <SetupOrLogin ready={ready} onDone={load} />;
  if (!state) {
    return (
      <div className="flex min-h-[80dvh] flex-col items-center justify-center gap-3">
        <div className="float text-5xl">🎁</div>
        {msg && <p className="text-sm text-[var(--festive-2)]">{msg.text}</p>}
        {msg && (
          <button type="button" className="btn btn-primary" onClick={load}>
            Try again
          </button>
        )}
      </div>
    );
  }

  const me = state.members.find((m) => m.id === state.admin_member_id);
  const setup = state.status === "setup";
  const joined = state.members.filter((m) => m.logged_in).length;
  const spun = state.members.filter((m) => m.spun).length;
  const anySpun = spun > 0;

  const waText = (m: Member) =>
    `🎅 Hi ${m.name}! You're in our Secret Santa (${state.group_name}).\n\nOpen ${origin} and enter your code: *${m.code}*\n\nYour code works in one browser only, so open the link in the same app every time. Want it on your home screen? Add it first, then enter the code there.\n\nSpin to find out who you're gifting. Keep it secret! 🤫🎁`;

  const openMyPage = async () => {
    if (!me) return;
    const r = await api("/api/login", { code: me.code });
    if (r.ok) window.location.href = "/";
    else setMsg({ text: friendly(r.data.error), bad: true });
  };

  const logout = async () => {
    await api("/api/admin/logout", {});
    load();
  };

  const statusText = setup ? "Adding people" : state.status === "drawn" ? "Draw done" : "Revealed";

  return (
    <div className="mx-auto max-w-2xl space-y-5 pb-28">
      <header className="flex items-center justify-between gap-3 pt-6">
        <div className="min-w-0">
          <p className="label">Admin</p>
          <h1 className="font-display truncate text-3xl">
            <span className="foil">{state.group_name}</span>
          </h1>
        </div>
        <button type="button" className="btn btn-ghost !px-3 !py-2 text-sm" onClick={logout}>
          Log out
        </button>
      </header>

      <section className="grid grid-cols-3 gap-3">
        {[
          [statusText, "Status"],
          [`${joined}/${state.members.length}`, "Joined"],
          [`${spun}/${state.members.length}`, "Spun"],
        ].map(([v, l]) => (
          <div key={l} className="card p-4 text-center">
            <div className="font-display text-xl font-semibold">{v}</div>
            <div className="text-xs uppercase tracking-widest text-[var(--muted)]">{l}</div>
          </div>
        ))}
      </section>

      {msg && (
        <p className={`card px-4 py-3 text-sm ${msg.bad ? "text-[var(--festive-2)]" : "text-[var(--ok)]"}`} role="status">
          {msg.text}
        </p>
      )}

      {me && (
        <section className="card flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <p className="label mb-1">You play too</p>
            <p className="text-sm text-[var(--muted)]">
              Your player code: <span className="font-mono text-base font-bold tracking-widest text-[var(--text)]">{me.code}</span>
            </p>
          </div>
          <button type="button" className="btn btn-primary !py-2" onClick={openMyPage}>
            Open my Santa page
          </button>
        </section>
      )}

      {/* People */}
      <section className="card p-5">
        <div className="mb-4 flex items-end justify-between">
          <div>
            <p className="label mb-1">Step 1</p>
            <h2 className="font-display text-2xl">People ({state.members.length})</h2>
          </div>
          {!setup && <span className="chip">🔒 Locked</span>}
        </div>
        {setup && (
          <form
            className="mb-4 flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act({ action: "add_member", name: newName })) setNewName("");
            }}
          >
            <input className="input" placeholder="Add a name" maxLength={40} value={newName} onChange={(e) => setNewName(e.target.value)} />
            <button className="btn btn-primary shrink-0" disabled={busy || !newName.trim()}>
              Add
            </button>
          </form>
        )}
        <ul className="divide-y divide-[var(--border)]">
          {state.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-2 py-3">
              <div className="mr-auto min-w-0">
                <div className="truncate font-semibold">
                  {m.name} {m.is_admin && <span className="chip chip-gold ml-1">you</span>}
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  <span className="font-mono text-sm tracking-widest text-[var(--muted)]">{m.code}</span>
                  <span className={`chip ${m.logged_in ? "chip-on" : ""}`}>{m.logged_in ? "Joined" : "Not joined"}</span>
                  {m.device_locked && <span className="chip">📱 Phone linked</span>}
                  {!setup && <span className={`chip ${m.spun ? "chip-on" : ""}`}>{m.spun ? "Seen name ✓" : "Not spun"}</span>}
                </div>
              </div>
              <CopyButton text={m.code} />
              <a className="btn btn-ghost !px-3 !py-1.5 text-xs" href={`https://wa.me/?text=${encodeURIComponent(waText(m))}`} target="_blank" rel="noopener noreferrer">
                WhatsApp
              </a>
              {m.device_locked && (
                <button
                  type="button"
                  className="btn btn-ghost !px-3 !py-1.5 text-xs"
                  disabled={busy}
                  onClick={() =>
                    window.confirm(`Reset ${m.name}'s phone? Their code will work on a new phone, and the old phone is logged out.`) &&
                    act({ action: "reset_device", id: m.id }, `${m.name}'s code can now be used on a new phone.`)
                  }
                >
                  Reset phone
                </button>
              )}
              {setup && !m.is_admin && (
                <button
                  type="button"
                  className="btn btn-ghost !px-3 !py-1.5 text-xs"
                  disabled={busy}
                  aria-label={`Remove ${m.name}`}
                  onClick={() => window.confirm(`Remove ${m.name}?`) && act({ action: "remove_member", id: m.id })}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ul>
        <p className="mt-3 text-xs text-[var(--muted)]">Each code works on one phone only: the first phone that uses it.</p>
        {state.members.some((m) => m.device_locked) && (
          <button
            type="button"
            className="btn btn-ghost mt-3 w-full text-sm"
            disabled={busy}
            onClick={() =>
              window.confirm("Reset all phones? Every code can then be used on a new phone, and everyone is logged out.") &&
              act({ action: "reset_all_devices" }, "All phones reset. Codes can be used on new phones.")
            }
          >
            📱 Reset all phones
          </button>
        )}
      </section>

      {/* Exclusions */}
      <section className="card p-5">
        <p className="label mb-1">Step 2 (optional)</p>
        <h2 className="font-display mb-1 text-2xl">Keep apart</h2>
        <p className="mb-4 text-sm text-[var(--muted)]">Pairs who should not get each other, like a husband and wife.</p>
        {setup && state.members.length >= 2 && (
          <form
            className="mb-4 grid grid-cols-[1fr_1fr_auto] gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await act({ action: "add_exclusion", a: exA, b: exB })) {
                setExA("");
                setExB("");
              }
            }}
          >
            <select className="input !px-3" value={exA} onChange={(e) => setExA(e.target.value)}>
              <option value="">Person</option>
              {state.members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <select className="input !px-3" value={exB} onChange={(e) => setExB(e.target.value)}>
              <option value="">and</option>
              {state.members
                .filter((m) => m.id !== exA)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
            </select>
            <button className="btn btn-primary" disabled={busy || !exA || !exB}>
              Add
            </button>
          </form>
        )}
        {state.exclusions.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">No pairs yet.</p>
        ) : (
          <ul className="space-y-2">
            {state.exclusions.map((e) => (
              <li key={`${e.a}-${e.b}`} className="flex items-center justify-between rounded-2xl border border-[var(--border)] bg-black/20 px-4 py-2">
                <span>
                  {nameOf.get(e.a)} <span className="text-[var(--accent)]">✕</span> {nameOf.get(e.b)}
                </span>
                {setup && (
                  <button type="button" className="text-sm text-[var(--muted)] underline" onClick={() => act({ action: "remove_exclusion", a: e.a, b: e.b })}>
                    remove
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Draw */}
      <section className="card p-5">
        <p className="label mb-1">Step 3</p>
        <h2 className="font-display mb-2 text-2xl">The draw</h2>
        {setup ? (
          <>
            <p className="mb-4 text-sm text-[var(--muted)]">
              Everyone is matched at once on the server. Nobody gets themselves, no two people get each other, and your keep-apart pairs are respected.
              After this the list is locked. You will not see who got whom.
            </p>
            <button
              type="button"
              className="btn btn-primary w-full py-4 text-lg"
              disabled={busy || state.members.length < 3}
              onClick={() =>
                window.confirm(`Start the draw for ${state.members.length} people? The list will be locked.`) &&
                act({ action: "start_draw" }, "🎉 Draw done! Share the codes so everyone can spin.")
              }
            >
              🎲 Start draw
            </button>
            {state.members.length < 3 && <p className="mt-2 text-center text-sm text-[var(--muted)]">Add at least 3 people.</p>}
          </>
        ) : (
          <>
            <p className="mb-4 text-sm text-[var(--muted)]">
              Draw done{state.drawn_at ? ` on ${new Date(state.drawn_at).toLocaleString()}` : ""}. Matches are secret, even from you.
            </p>
            {state.status === "drawn" && (
              <button
                type="button"
                className="btn btn-ghost w-full"
                disabled={busy || anySpun}
                onClick={() =>
                  window.confirm("Reset the draw? All matches and messages will be deleted and you can edit the list again.") &&
                  act({ action: "reset_draw" }, "Draw reset. You can edit the list again.")
                }
              >
                ↺ Reset draw
              </button>
            )}
            {state.status === "drawn" && anySpun && <p className="mt-2 text-center text-xs text-[var(--muted)]">Reset is off because someone has already seen their name.</p>}
          </>
        )}
      </section>

      {/* Reveal */}
      <section className="card p-5">
        <p className="label mb-1">Step 4</p>
        <h2 className="font-display mb-2 text-2xl">Reveal day</h2>
        {state.status !== "revealed" && (
          <>
            <p className="mb-3 text-sm text-[var(--muted)]">Set the reveal date and time. Everyone sees a countdown. On the day, press Reveal all.</p>
            <div className="mb-4 flex gap-2">
              <input className="input" type="datetime-local" value={revealInput} onChange={(e) => setRevealInput(e.target.value)} />
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                disabled={busy}
                onClick={() => act({ action: "settings", reveal_at: revealInput ? new Date(revealInput).toISOString() : null }, "Reveal date saved.")}
              >
                Save
              </button>
            </div>
            {state.reveal_at && (
              <div className="mb-4">
                <Countdown to={state.reveal_at} compact />
              </div>
            )}
            <button
              type="button"
              className="btn btn-danger w-full py-3"
              disabled={busy || state.status !== "drawn"}
              onClick={() => window.confirm("Reveal everyone's Secret Santa to the whole group now? This can't be undone.") && act({ action: "reveal_all" }, "🎉 Revealed to everyone!")}
            >
              🎁 Reveal all
            </button>
          </>
        )}
        {state.status === "revealed" && state.reveal && <RevealList list={state.reveal} />}
      </section>

      {/* Look and feel */}
      <section className="card p-5">
        <p className="label mb-1">Settings</p>
        <h2 className="font-display mb-4 text-2xl">Look and feel</h2>
        <div className="mb-5 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {THEMES.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`swatch card ${state.theme === t.id ? "swatch-on" : ""}`}
              onClick={() => {
                applyTheme(t.id);
                act({ action: "settings", theme: t.id });
              }}
            >
              <div className="mb-2 flex gap-1">
                {t.colors.map((c) => (
                  <span key={c} className="h-6 w-6 rounded-full border border-white/20" style={{ background: c }} />
                ))}
              </div>
              <div className="font-semibold">{t.name}</div>
              <div className="text-xs text-[var(--muted)]">{t.note}</div>
            </button>
          ))}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm">
            <span className="mb-1 block text-[var(--muted)]">Group name</span>
            <input className="input" maxLength={40} value={groupName} onChange={(e) => setGroupName(e.target.value)} />
          </label>
          <label className="text-sm">
            <span className="mb-1 block text-[var(--muted)]">Gift budget (optional)</span>
            <input className="input" maxLength={60} placeholder="e.g. ₹500 to ₹1000" value={budget} onChange={(e) => setBudget(e.target.value)} />
          </label>
        </div>
        <button type="button" className="btn btn-ghost mt-3 w-full" disabled={busy} onClick={() => act({ action: "settings", group_name: groupName, budget }, "Saved.")}>
          Save
        </button>
      </section>

      {/* Danger zone */}
      <section className="card border-[var(--festive-2)]/50 p-5">
        <p className="label mb-1">Danger zone</p>
        <h2 className="font-display mb-2 text-2xl">Delete group</h2>
        <p className="mb-3 text-sm text-[var(--muted)]">
          Removes everyone, all codes, the draw, keep-apart pairs, messages and phone links, and resets the settings. You stay the admin with
          the same PIN and get a new player code. Type DELETE to confirm.
        </p>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (delText !== "DELETE") return;
            if (await act({ action: "delete_group", confirm: delText }, "Group deleted. Add people to start a new one.")) {
              setDelText("");
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }}
        >
          <input className="input" placeholder="Type DELETE" value={delText} onChange={(e) => setDelText(e.target.value)} autoCapitalize="characters" />
          <button className="btn btn-danger shrink-0" disabled={busy || delText !== "DELETE"}>
            Delete group
          </button>
        </form>
      </section>
    </div>
  );
}
