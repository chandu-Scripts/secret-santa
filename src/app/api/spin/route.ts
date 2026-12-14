import { NextRequest } from "next/server";
import { MEMBER_COOKIE, errorResponse, json, sameOrigin } from "@/lib/http";
import { rpc } from "@/lib/supabase";

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (!token) return json({ error: "not_logged_in" }, 401);
  try {
    return json(await rpc("ss_member_spin", { p_token: token }));
  } catch (e) {
    return errorResponse(e);
  }
}
