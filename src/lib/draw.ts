// Secret Santa draw.
// Rules:
//  1. nobody gets themselves
//  2. every person gives exactly once and receives exactly once
//  3. with 3 or more people, no two people get each other (no A->B and B->A)
//  4. exclusion pairs (e.g. a couple) never get each other, in either direction

export type Pair = { santa: string; giftee: string };
export type Exclusion = [string, string];

export class DrawError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrawError";
  }
}

type Rng = () => number;

function shuffle<T>(items: T[], rng: Rng): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pairKey(a: string, b: string) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Checks every rule. Returns null when valid, or a short reason. */
export function validateDraw(ids: string[], exclusions: Exclusion[], pairs: Pair[]): string | null {
  const n = ids.length;
  const members = new Set(ids);
  if (members.size !== n) return "duplicate ids";
  if (pairs.length !== n) return "wrong number of pairs";
  const givers = new Set<string>();
  const receivers = new Set<string>();
  const giftOf = new Map<string, string>();
  for (const p of pairs) {
    if (!members.has(p.santa) || !members.has(p.giftee)) return "unknown person";
    if (p.santa === p.giftee) return "someone got themselves";
    givers.add(p.santa);
    receivers.add(p.giftee);
    giftOf.set(p.santa, p.giftee);
  }
  if (givers.size !== n) return "someone gives twice or not at all";
  if (receivers.size !== n) return "someone receives twice or not at all";
  if (n >= 3) {
    for (const [s, g] of giftOf) {
      if (giftOf.get(g) === s) return "two people got each other";
    }
  }
  const banned = new Set(exclusions.map(([a, b]) => pairKey(a, b)));
  for (const p of pairs) {
    if (banned.has(pairKey(p.santa, p.giftee))) return "an exclusion pair was matched";
  }
  return null;
}

/** True when a perfect matching ignoring the "no swap" rule exists (quick impossibility check). */
function hasMatching(ids: string[], allowed: Map<string, string[]>): boolean {
  const matchOf = new Map<string, string>(); // giftee -> santa
  const tryAssign = (santa: string, seen: Set<string>): boolean => {
    for (const g of allowed.get(santa) ?? []) {
      if (seen.has(g)) continue;
      seen.add(g);
      const current = matchOf.get(g);
      if (current === undefined || tryAssign(current, seen)) {
        matchOf.set(g, santa);
        return true;
      }
    }
    return false;
  };
  return ids.every((id) => tryAssign(id, new Set()));
}

/**
 * Draws Secret Santa pairs. Throws DrawError when the rules cannot be met.
 * Uses uniform random sampling first (fair for everyone) and falls back to a
 * randomised backtracking search when exclusions make random hits rare.
 */
export function drawPairs(ids: string[], exclusions: Exclusion[] = [], rng: Rng = Math.random): Pair[] {
  const n = ids.length;
  if (n < 3) throw new DrawError("Add at least 3 people before the draw.");
  if (new Set(ids).size !== n) throw new DrawError("Duplicate people in the list.");

  const banned = new Set(exclusions.map(([a, b]) => pairKey(a, b)));
  const allowed = new Map<string, string[]>();
  for (const s of ids) {
    allowed.set(
      s,
      ids.filter((g) => g !== s && !banned.has(pairKey(s, g))),
    );
  }
  for (const s of ids) {
    if ((allowed.get(s) ?? []).length === 0) {
      throw new DrawError("Too many exclusions: someone has nobody left to give a gift to.");
    }
  }
  if (!hasMatching(ids, allowed)) {
    throw new DrawError("These exclusion pairs make a fair draw impossible. Remove one and try again.");
  }

  // 1) Uniform rejection sampling.
  for (let attempt = 0; attempt < 1000; attempt++) {
    const perm = shuffle(ids, rng);
    const pairs = ids.map((s, i) => ({ santa: s, giftee: perm[i] }));
    if (validateDraw(ids, exclusions, pairs) === null) return pairs;
  }

  // 2) Randomised backtracking (most constrained person first).
  const order = shuffle(ids, rng).sort((a, b) => allowed.get(a)!.length - allowed.get(b)!.length);
  const giftOf = new Map<string, string>();
  const taken = new Set<string>();
  let steps = 0;
  const LIMIT = 2_000_000;
  const place = (idx: number): boolean => {
    if (idx === order.length) return true;
    if (++steps > LIMIT) return false;
    const s = order[idx];
    for (const g of shuffle(allowed.get(s)!, rng)) {
      if (taken.has(g)) continue;
      if (n >= 3 && giftOf.get(g) === s) continue;
      giftOf.set(s, g);
      taken.add(g);
      if (place(idx + 1)) return true;
      giftOf.delete(s);
      taken.delete(g);
    }
    return false;
  };
  if (place(0)) {
    const pairs = ids.map((s) => ({ santa: s, giftee: giftOf.get(s)! }));
    if (validateDraw(ids, exclusions, pairs) === null) return pairs;
  }
  throw new DrawError("These exclusion pairs make a fair draw impossible. Remove one and try again.");
}
