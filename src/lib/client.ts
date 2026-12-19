"use client";

export type Theme = "evergreen" | "frost" | "candy";

export const THEMES: { id: Theme; name: string; note: string; colors: string[] }[] = [
  { id: "evergreen", name: "Evergreen Gold", note: "Deep pine, gold foil, cranberry", colors: ["#12352a", "#e3b04b", "#c9363f"] },
  { id: "frost", name: "Midnight Frost", note: "Snowy night blue and silver", colors: ["#16285a", "#d6e6ff", "#79aefc"] },
  { id: "candy", name: "Candy Cane", note: "Berry pink and fresh mint", colors: ["#45122f", "#ff94c2", "#4fbf8b"] },
];

export function applyTheme(theme: string | undefined | null) {
  const t = THEMES.some((x) => x.id === theme) ? (theme as Theme) : "evergreen";
  document.documentElement.dataset.theme = t;
  try {
    localStorage.setItem("ss-theme", t);
  } catch {}
}

const MESSAGES: Record<string, string> = {
  bad_code: "That code doesn't look right. Check it and try again.",
  bad_pin: "Wrong PIN.",
  too_many_attempts: "Too many tries. Please wait a few minutes.",
  not_logged_in: "Please log in again.",
  not_admin: "Please log in as admin again.",
  bad_name: "Names must be 1 to 40 characters.",
  duplicate_name: "That name is already on the list.",
  too_many_members: "The list is full (50 people max).",
  locked: "The draw has started, so the list is locked.",
  cannot_remove_admin: "You can't remove yourself, you're the admin.",
  bad_pair: "Pick two different people.",
  need_three: "Add at least 3 people first.",
  already_drawn: "The draw is already done.",
  not_drawn: "Start the draw first.",
  already_revealed_by_someone: "Someone has already seen their name, so the draw can't be reset.",
  not_started: "The draw hasn't started yet.",
  spin_first: "Spin first to see who you're gifting.",
  bad_message: "Messages must be 1 to 300 characters.",
  slow_down: "Slow down a little, try again in a bit.",
  already_setup: "The admin is already set up. Log in with the PIN.",
  server_not_configured: "The server isn't configured yet (missing Supabase settings).",
  database_unreachable: "Can't reach the server right now. You're still signed in, so just try again in a minute.",
  database_error: "Something went wrong on the server. You're still signed in, so just try again.",
  server_error: "Something went wrong on the server. You're still signed in, so just try again.",
  offline: "No internet connection. You're still signed in; this page will try again by itself.",
  bad_date: "That date doesn't look right.",
  code_in_use:
    "This code was already opened in another browser or app (for example WhatsApp, Safari, Chrome or the home screen icon) or on another phone. Open the link where you first entered your code, or ask the organiser to tap Reset phone for you.",
  bad_device: "Couldn't recognise this phone. Reload the page and try again.",
  confirm_delete: "Type DELETE to confirm.",
  not_found: "That person isn't on the list any more.",
};

export function friendly(error: string | undefined, fallback = "Something went wrong. Try again.") {
  return (error && MESSAGES[error]) || fallback;
}

export async function api<T = Record<string, unknown>>(
  path: string,
  body?: unknown,
): Promise<{ ok: boolean; status: number; data: T & { error?: string; message?: string } }> {
  try {
    const res = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "offline" } as T & { error?: string } };
  }
}
