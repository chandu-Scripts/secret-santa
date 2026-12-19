import { NextRequest } from "next/server";
import { COOKIE_DAYS, DEVICE_COOKIE, MEMBER_COOKIE, clientIp, deviceId, errorResponse, json, rateLimited, readJson, sameOrigin, setSessionCookie, str } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  if (rateLimited(req, "login", 10, 60_000)) return json({ error: "too_many_attempts" }, 429);
  const body = await readJson(req);
  const code = str(body.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) return json({ error: "bad_code" }, 400);
  const device = deviceId(req);
  try {
    const r = await rpc<{ ok: boolean; token?: string; name?: string; error?: string }>("ss_member_login", {
      p_code: code,
      p_device: device.id,
      p_ip: clientIp(req) || null,
    });
    const status = r.error === "too_many_attempts" ? 429 : r.error === "code_in_use" ? 409 : 400;
    const res = !r.ok || !r.token ? json({ error: r.error ?? "bad_code" }, status) : json({ ok: true, name: r.name });
    // the phone keeps its id after logout, so the same code works here again
    if (device.isNew) setSessionCookie(res, DEVICE_COOKIE, device.id, COOKIE_DAYS);
    if (r.ok && r.token) setSessionCookie(res, MEMBER_COOKIE, r.token, COOKIE_DAYS);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
