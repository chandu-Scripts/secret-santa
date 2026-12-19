import { NextRequest } from "next/server";
import { ADMIN_COOKIE, COOKIE_DAYS, clientIp, errorResponse, json, rateLimited, readJson, sameOrigin, setSessionCookie, str } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  if (rateLimited(req, "admin-login", 5, 60_000)) return json({ error: "too_many_attempts" }, 429);
  const body = await readJson(req);
  const pin = str(body.pin, 100);
  if (pin.length < 1) return json({ error: "bad_pin" }, 400);
  try {
    const r = await rpc<{ ok: boolean; token?: string; error?: string }>("ss_admin_login", { p_pin: pin, p_ip: clientIp(req) || null });
    if (!r.ok || !r.token) return json({ error: r.error ?? "bad_pin" }, r.error === "too_many_attempts" ? 429 : 400);
    const res = json({ ok: true });
    setSessionCookie(res, ADMIN_COOKIE, r.token, COOKIE_DAYS);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
