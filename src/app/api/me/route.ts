import { NextRequest } from "next/server";
import { COOKIE_DAYS, DEVICE_COOKIE, MEMBER_COOKIE, clearCookie, errorResponse, json, setSessionCookie } from "@/lib/http";
import { RpcError, rpc } from "@/lib/supabase";

export async function GET(req: NextRequest) {
  const token = req.cookies.get(MEMBER_COOKIE)?.value;
  if (!token) return json({ error: "not_logged_in" }, 401);
  try {
    const res = json(await rpc("ss_member_state", { p_token: token }));
    // keep this phone signed in (and linked to its code) until Log out
    setSessionCookie(res, MEMBER_COOKIE, token, COOKIE_DAYS);
    const device = req.cookies.get(DEVICE_COOKIE)?.value;
    if (device && /^[A-Za-z0-9_-]{43}$/.test(device)) setSessionCookie(res, DEVICE_COOKIE, device, COOKIE_DAYS);
    return res;
  } catch (e) {
    if (e instanceof RpcError && e.status === 401) {
      const res = json({ error: "not_logged_in" }, 401);
      clearCookie(res, MEMBER_COOKIE);
      return res;
    }
    return errorResponse(e);
  }
}
