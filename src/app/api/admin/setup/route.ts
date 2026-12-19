import { NextRequest } from "next/server";
import { ADMIN_COOKIE, COOKIE_DAYS, errorResponse, json, rateLimited, readJson, sameOrigin, setSessionCookie, str } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  if (rateLimited(req, "setup", 10, 60_000)) return json({ error: "too_many_attempts" }, 429);
  const body = await readJson(req);
  const name = str(body.name, 60).trim();
  const pin = str(body.pin, 100);
  if (name.length < 1 || name.length > 40) return json({ error: "bad_name" }, 400);
  if (pin.length < 6 || pin.length > 64) return json({ error: "bad_pin" }, 400);
  try {
    const r = await rpc<{ token: string }>("ss_admin_setup", { p_name: name, p_pin: pin });
    const res = json({ ok: true });
    setSessionCookie(res, ADMIN_COOKIE, r.token, COOKIE_DAYS);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
