import { NextRequest } from "next/server";
import { MEMBER_COOKIE, errorResponse, json, rateLimited, readJson, sameOrigin, setSessionCookie, str } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  if (rateLimited(req, "login", 10, 60_000)) return json({ error: "too_many_attempts" }, 429);
  const body = await readJson(req);
  const code = str(body.code, 20).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length !== 6) return json({ error: "bad_code" }, 400);
  try {
    const r = await rpc<{ ok: boolean; token?: string; name?: string; error?: string }>("ss_member_login", { p_code: code });
    if (!r.ok || !r.token) return json({ error: r.error ?? "bad_code" }, r.error === "too_many_attempts" ? 429 : 400);
    const res = json({ ok: true, name: r.name });
    setSessionCookie(res, MEMBER_COOKIE, r.token, 180);
    return res;
  } catch (e) {
    return errorResponse(e);
  }
}
