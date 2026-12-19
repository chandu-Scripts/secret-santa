import { NextRequest } from "next/server";
import { DrawError, drawPairs, type Exclusion } from "@/lib/draw";
import { ADMIN_COOKIE, COOKIE_DAYS, clearCookie, errorResponse, json, readJson, sameOrigin, setSessionCookie, str } from "@/lib/http";
import { RpcError, rpc } from "@/lib/supabase";

type AdminState = {
  status: "setup" | "drawn" | "revealed";
  members: { id: string; name: string }[];
  exclusions: { a: string; b: string }[];
  [k: string]: unknown;
};

const uuid = (v: unknown) => {
  const s = str(v, 64);
  return /^[0-9a-f-]{36}$/i.test(s) ? s : null;
};

function unauthorized() {
  const res = json({ error: "not_admin" }, 401);
  clearCookie(res, ADMIN_COOKIE);
  return res;
}

export async function GET(req: NextRequest) {
  const token = req.cookies.get(ADMIN_COOKIE)?.value;
  if (!token) return json({ error: "not_admin" }, 401);
  try {
    const state = await rpc<AdminState>("ss_admin_state", { p_token: token });
    const reveal = state.status === "revealed" ? await rpc("ss_admin_reveal_list", { p_token: token }) : null;
    const res = json({ ...state, reveal });
    setSessionCookie(res, ADMIN_COOKIE, token, COOKIE_DAYS); // stay signed in until Log out
    return res;
  } catch (e) {
    if (e instanceof RpcError && e.status === 401) return unauthorized();
    return errorResponse(e);
  }
}

export async function POST(req: NextRequest) {
  if (!sameOrigin(req)) return json({ error: "bad_origin" }, 403);
  const token = req.cookies.get(ADMIN_COOKIE)?.value;
  if (!token) return json({ error: "not_admin" }, 401);
  const body = await readJson(req);
  const action = str(body.action, 40);
  const p_token = token;
  try {
    switch (action) {
      case "add_member": {
        const name = str(body.name, 60).trim();
        if (!name || name.length > 40) return json({ error: "bad_name" }, 400);
        await rpc("ss_admin_add_member", { p_token, p_name: name });
        break;
      }
      case "remove_member": {
        const id = uuid(body.id);
        if (!id) return json({ error: "bad_request" }, 400);
        await rpc("ss_admin_remove_member", { p_token, p_id: id });
        break;
      }
      case "add_exclusion":
      case "remove_exclusion": {
        const a = uuid(body.a);
        const b = uuid(body.b);
        if (!a || !b || a === b) return json({ error: "bad_pair" }, 400);
        await rpc(action === "add_exclusion" ? "ss_admin_add_exclusion" : "ss_admin_remove_exclusion", { p_token, p_a: a, p_b: b });
        break;
      }
      case "start_draw": {
        const state = await rpc<AdminState>("ss_admin_state", { p_token });
        if (state.status !== "setup") return json({ error: "already_drawn" }, 400);
        const ids = state.members.map((m) => m.id);
        const exclusions: Exclusion[] = state.exclusions.map((e) => [e.a, e.b]);
        let pairs;
        try {
          pairs = drawPairs(ids, exclusions);
        } catch (err) {
          if (err instanceof DrawError) return json({ error: "draw_impossible", message: err.message }, 400);
          throw err;
        }
        // The pairs go straight to the database and are never sent back to the admin.
        await rpc("ss_admin_commit_draw", { p_token, p_pairs: pairs });
        break;
      }
      case "reset_draw":
        await rpc("ss_admin_reset_draw", { p_token });
        break;
      case "reveal_all":
        await rpc("ss_admin_reveal_all", { p_token });
        break;
      case "reset_device": {
        const id = uuid(body.id);
        if (!id) return json({ error: "bad_request" }, 400);
        await rpc("ss_admin_reset_device", { p_token, p_id: id });
        break;
      }
      case "reset_all_devices":
        await rpc("ss_admin_reset_all_devices", { p_token });
        break;
      case "delete_group":
        if (str(body.confirm, 20) !== "DELETE") return json({ error: "confirm_delete" }, 400);
        await rpc("ss_admin_delete_group", { p_token, p_confirm: "DELETE" });
        break;
      case "settings": {
        const patch: Record<string, unknown> = {};
        if (typeof body.theme === "string") patch.theme = body.theme;
        if (typeof body.budget === "string") patch.budget = str(body.budget, 60);
        if (typeof body.group_name === "string") patch.group_name = str(body.group_name, 40);
        if ("reveal_at" in body) {
          if (body.reveal_at === null || body.reveal_at === "") patch.reveal_at = null;
          else {
            const d = new Date(str(body.reveal_at, 40));
            if (Number.isNaN(d.getTime())) return json({ error: "bad_date" }, 400);
            patch.reveal_at = d.toISOString();
          }
        }
        await rpc("ss_admin_update_settings", { p_token, p_patch: patch });
        break;
      }
      default:
        return json({ error: "unknown_action" }, 400);
    }
    return json({ ok: true });
  } catch (e) {
    if (e instanceof RpcError && e.status === 401) return unauthorized();
    return errorResponse(e);
  }
}
