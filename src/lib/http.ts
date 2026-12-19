import { NextRequest, NextResponse } from "next/server";
import { RpcError } from "./supabase";

export const MEMBER_COOKIE = "ss_member";
export const ADMIN_COOKIE = "ss_admin";
export const DEVICE_COOKIE = "ss_device";
/**
 * People stay signed in until they press Log out. Browsers keep a cookie for
 * at most 400 days, so every visit renews it for another 400 days.
 */
export const COOKIE_DAYS = 400;

/** This phone's random id (kept in an httpOnly cookie, never shown). */
export function deviceId(req: NextRequest): { id: string; isNew: boolean } {
  const v = req.cookies.get(DEVICE_COOKIE)?.value ?? "";
  if (/^[A-Za-z0-9_-]{43}$/.test(v)) return { id: v, isNew: false };
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return { id: Buffer.from(bytes).toString("base64url"), isNew: true };
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(err: unknown) {
  if (err instanceof RpcError) return json({ error: err.message }, err.status);
  console.error(err);
  return json({ error: "server_error" }, 500);
}

/** Blocks cross-site POSTs: the Origin header must match this site. */
export function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return true; // same-origin fetches from older browsers; cookies are SameSite=Lax anyway
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function setSessionCookie(res: NextResponse, name: string, token: string, days: number) {
  res.cookies.set(name, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: days * 24 * 60 * 60,
  });
}

export function clearCookie(res: NextResponse, name: string) {
  res.cookies.set(name, "", { httpOnly: true, path: "/", maxAge: 0, sameSite: "lax" });
}

/** The caller's IP as Vercel reports it (first x-forwarded-for entry). */
export function clientIp(req: NextRequest): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64);
}

// Best-effort per-IP limiter. The database also limits failed attempts globally,
// so guessing codes stays slow even across many server instances.
const buckets = new Map<string, { count: number; reset: number }>();
export function rateLimited(req: NextRequest, key: string, max: number, windowMs: number): boolean {
  const ip = clientIp(req) || "local";
  const id = `${key}:${ip}`;
  const now = Date.now();
  const b = buckets.get(id);
  if (!b || b.reset < now) {
    buckets.set(id, { count: 1, reset: now + windowMs });
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.reset < now) buckets.delete(k);
    }
    return false;
  }
  b.count += 1;
  return b.count > max;
}

export async function readJson(req: NextRequest): Promise<Record<string, unknown>> {
  try {
    const body = await req.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const str = (v: unknown, max = 500) => (typeof v === "string" ? v.slice(0, max) : "");
