import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RpcError, rpc } from "./supabase";

function reply(status: number, body: string) {
  return vi.fn(async () => new Response(body, { status }));
}

async function errorOf(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as RpcError;
  }
  throw new Error("expected an error");
}

describe("rpc errors: only a real 'not logged in' answer logs someone out", () => {
  beforeEach(() => {
    process.env.SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  });
  afterEach(() => vi.unstubAllGlobals());

  it("returns the data on success", async () => {
    vi.stubGlobal("fetch", reply(200, '{"me":"Asha"}'));
    await expect(rpc("ss_member_state")).resolves.toEqual({ me: "Asha" });
  });

  it("the database saying not_logged_in is a 401", async () => {
    vi.stubGlobal("fetch", reply(400, '{"code":"P0001","message":"not_logged_in"}'));
    const e = await errorOf(rpc("ss_member_state"));
    expect([e.message, e.status]).toEqual(["not_logged_in", 401]);
  });

  it("an HTML error page (project paused or waking up) is 'unreachable', not a crash or a logout", async () => {
    vi.stubGlobal("fetch", reply(503, "<html><body>Project paused</body></html>"));
    const e = await errorOf(rpc("ss_member_state"));
    expect(e).toBeInstanceOf(RpcError);
    expect([e.message, e.status]).toEqual(["database_unreachable", 503]);
  });

  it("a JSON 5xx error is 'unreachable'", async () => {
    vi.stubGlobal("fetch", reply(502, '{"message":"bad gateway"}'));
    const e = await errorOf(rpc("ss_member_state"));
    expect([e.message, e.status]).toEqual(["database_unreachable", 503]);
  });

  it("a network failure or timeout is 'unreachable'", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); }));
    const e = await errorOf(rpc("ss_member_state"));
    expect([e.message, e.status]).toEqual(["database_unreachable", 503]);
  });

  it("the words not_logged_in in some other error never log anyone out", async () => {
    vi.stubGlobal("fetch", reply(500, '{"code":"XX000","message":"not_logged_in"}'));
    const e = await errorOf(rpc("ss_member_state"));
    expect(e.status).not.toBe(401);
  });

  it("other database rule errors stay 400 with their name", async () => {
    vi.stubGlobal("fetch", reply(400, '{"code":"P0001","message":"spin_first"}'));
    const e = await errorOf(rpc("ss_member_send"));
    expect([e.message, e.status]).toEqual(["spin_first", 400]);
  });
});
