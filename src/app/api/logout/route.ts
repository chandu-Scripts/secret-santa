import { NextRequest } from "next/server";
import { MEMBER_COOKIE, clearCookie, json, sameOrigin } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (token) await rpc("ss_logout", { p_token: token }).catch(() => null);
  const res = json({ ok: true });
  clearCookie(res, MEMBER_COOKIE);
  return res;
}
