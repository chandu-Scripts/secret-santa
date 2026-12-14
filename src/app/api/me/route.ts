import { NextRequest } from "next/server";
import { MEMBER_COOKIE, clearCookie, errorResponse, json } from "@/lib/http";
import { RpcError, rpc } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (!token) return json({ error: "not_logged_in" }, 401);
  try {
    return json(await rpc("ss_member_state", { p_token: token }));
  } catch (e) {
    if (e instanceof RpcError && e.status === 401) {
      const res = json({ error: "not_logged_in" }, 401);
      clearCookie(res, MEMBER_COOKIE);
      return res;
    }
    return errorResponse(e);
  }
}
