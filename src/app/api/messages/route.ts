import { NextRequest } from "next/server";
import { MEMBER_COOKIE, errorResponse, json, rateLimited, readJson, sameOrigin, str } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (!token) return json({ error: "not_logged_in" }, 401);
  try {
    return json(await rpc("ss_member_messages", { p_token: token }));
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  if (rateLimited(req, "message", 20, 60_000)) return json({ error: "slow_down" }, 429);
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (!token) return json({ error: "not_logged_in" }, 401);
  const body = await readJson(req);
  const to = str(body.to, 10);
  const text = str(body.body, 400).trim();
  if (to !== "giftee" && to !== "santa") return json({ error: "bad_target" }, 400);
  if (text.length < 1 || text.length > 300) return json({ error: "bad_message" }, 400);
  try {
    await rpc("ss_member_send", { p_token: token, p_to: to, p_body: text });
    return json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
