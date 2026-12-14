"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, friendly } from "@/lib/client";

type Msg = { mine: boolean; body: string; at: string };
type Inbox = { to_giftee: Msg[]; from_santa: Msg[]; can_message_giftee: boolean; can_message_santa: boolean };

export default function Messages({ giftee }: { giftee: string | null }) {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [tab, setTab] = useState<"santa" | "giftee">("santa");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    const r = await api<Inbox>("/api/messages");
    if (r.ok) setInbox(r.data);
  }, []);

  useEffect(() => {
    const first = window.setTimeout(load, 0);
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, 15_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [load]);

  const msgs = inbox ? (tab === "santa" ? inbox.from_santa : inbox.to_giftee) : [];
  const canSend = inbox ? (tab === "santa" ? inbox.can_message_santa : inbox.can_message_giftee) : false;

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [msgs.length, tab]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setBusy(true);
    setErr("");
    const r = await api("/api/messages", { to: tab, body });
    setBusy(false);
    if (!r.ok) return setErr(friendly(r.data.error));
    setText("");
    load();
  };

  if (!inbox) return null;

  return (
    <section className="card p-5 fade-up">
      <p className="label mb-1">Secret notes</p>
      <h2 className="font-display mb-4 text-2xl">Anonymous messages</h2>
      <div className="mb-4 flex gap-1 rounded-full border border-[var(--border)] bg-black/20 p-1">
        <button type="button" className={`tab ${tab === "santa" ? "tab-on" : ""}`} onClick={() => setTab("santa")}>
          🎅 My Santa
        </button>
        <button type="button" className={`tab ${tab === "giftee" ? "tab-on" : ""}`} onClick={() => setTab("giftee")}>
          🎁 {giftee ? giftee : "My person"}
        </button>
      </div>
      <p className="mb-3 text-sm text-[var(--muted)]">
        {tab === "santa"
          ? "Notes from your Secret Santa. Your replies go back to them without anyone seeing names."
          : giftee
            ? `Write to ${giftee}. They'll only see "From your Secret Santa".`
            : "Spin first to find out who you're gifting."}
      </p>
      <div ref={listRef} className="mb-3 flex max-h-72 min-h-24 flex-col gap-2 overflow-y-auto pr-1">
        {msgs.length === 0 && <p className="m-auto text-sm text-[var(--muted)]">No messages yet.</p>}
        {msgs.map((m, i) => (
          <div key={i} className={`bubble ${m.mine ? "bubble-mine" : "bubble-theirs"}`}>
            {!m.mine && <div className="mb-0.5 text-[0.7rem] font-bold text-[var(--accent)]">{tab === "santa" ? "From your Secret Santa" : giftee}</div>}
            {m.body}
          </div>
        ))}
      </div>
      {canSend && (
        <form onSubmit={send} className="space-y-2">
          <textarea
            className="input min-h-20 resize-none"
            maxLength={300}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={tab === "santa" ? "Reply to your Santa..." : "Drop a hint, keep it secret..."}
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--muted)]">{text.length}/300</span>
            <button className="btn btn-primary !py-2" disabled={busy || !text.trim()}>
              {busy ? "Sending..." : "Send"}
            </button>
          </div>
          {err && <p className="text-sm text-[var(--festive-2)]">{err}</p>}
        </form>
      )}
    </section>
  );
}
