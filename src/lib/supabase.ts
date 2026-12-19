// Server-only helper: calls the ss_* Postgres functions through the Supabase REST API.
// Only the publishable key is needed, because every function checks a session token,
// the member code or the admin PIN itself, and the tables are not reachable directly.

export class RpcError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function config() {
  const url = process.env.SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new RpcError("server_not_configured", 500);
  }
  return { url, key };
}

const AUTH_ERRORS = new Set(["not_logged_in", "not_admin"]);
const TIMEOUT_MS = 8000;

export async function rpc<T = unknown>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { url, key } = config();
  let res: Response;
  try {
    res = await fetch(`${url}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: {
        apikey: key,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(args),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new RpcError("database_unreachable", 503);
  }
  let data: unknown = null;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : null;
  } catch {
    // An HTML error page (for example while the Supabase project is paused or waking up).
    throw new RpcError(res.ok ? "database_error" : "database_unreachable", res.ok ? 500 : 503);
  }
  if (!res.ok) {
    const body = (data ?? {}) as { message?: unknown; code?: unknown };
    const message = typeof body.message === "string" && body.message ? body.message : "database_error";
    if (body.code === "P0001" && AUTH_ERRORS.has(message)) throw new RpcError(message, 401);
    if (body.code === "P0001") throw new RpcError(message, 400);
    console.error("rpc error", fn, res.status, data);
    if (res.status >= 500) throw new RpcError("database_unreachable", 503);
    throw new RpcError("database_error", 500);
  }
  return data as T;
}
