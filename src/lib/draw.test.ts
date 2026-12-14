import { describe, expect, it } from "vitest";
import { DrawError, drawPairs, validateDraw, type Exclusion, type Pair } from "./draw";

const people = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);

// Small seeded RNG so failures can be reproduced.
function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function assertRules(ids: string[], exclusions: Exclusion[], pairs: Pair[]) {
  // Independent check, written separately from validateDraw.
  expect(pairs).toHaveLength(ids.length);
  const givers = pairs.map((p) => p.santa).sort();
  const receivers = pairs.map((p) => p.giftee).sort();
  expect(givers).toEqual([...ids].sort());
  expect(receivers).toEqual([...ids].sort());
  const map = new Map(pairs.map((p) => [p.santa, p.giftee]));
  for (const p of pairs) {
    expect(p.santa).not.toBe(p.giftee);
    if (ids.length >= 3) expect(map.get(p.giftee)).not.toBe(p.santa);
    for (const [a, b] of exclusions) {
      expect((p.santa === a && p.giftee === b) || (p.santa === b && p.giftee === a)).toBe(false);
    }
  }
  expect(validateDraw(ids, exclusions, pairs)).toBeNull();
}

// Brute force: does any valid assignment exist? (small n only)
function existsValid(ids: string[], exclusions: Exclusion[]): boolean {
  const n = ids.length;
  const used = new Array(n).fill(false);
  const perm: number[] = [];
  const go = (i: number): boolean => {
    if (i === n) {
      const pairs = ids.map((s, k) => ({ santa: s, giftee: ids[perm[k]] }));
      return validateDraw(ids, exclusions, pairs) === null;
    }
    for (let j = 0; j < n; j++) {
      if (used[j] || j === i) continue;
      used[j] = true;
      perm.push(j);
      if (go(i + 1)) return true;
      perm.pop();
      used[j] = false;
    }
    return false;
  };
  return go(0);
}

describe("drawPairs", () => {
  it("follows every rule 1000 times for each group size 3 to 20 (no exclusions)", () => {
    const rng = seeded(1);
    for (let n = 3; n <= 20; n++) {
      const ids = people(n);
      for (let run = 0; run < 1000; run++) {
        assertRules(ids, [], drawPairs(ids, [], rng));
      }
    }
  });

  it("follows every rule 1000 times for each group size 4 to 20 with couple exclusions", () => {
    const rng = seeded(2);
    for (let n = 4; n <= 20; n++) {
      const ids = people(n);
      for (let run = 0; run < 1000; run++) {
        // random couples: shuffle and pair up a random number of disjoint pairs
        const shuffled = [...ids].sort(() => rng() - 0.5);
        const couples = Math.floor(rng() * Math.floor(n / 2)) + 1;
        const exclusions: Exclusion[] = [];
        for (let c = 0; c < couples; c++) exclusions.push([shuffled[2 * c], shuffled[2 * c + 1]]);
        assertRules(ids, exclusions, drawPairs(ids, exclusions, rng));
      }
    }
  });

  it("handles heavy, overlapping exclusions or reports a clear error, matching brute force (n 3 to 7)", () => {
    const rng = seeded(3);
    for (let n = 3; n <= 7; n++) {
      const ids = people(n);
      const allPairs: Exclusion[] = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) allPairs.push([ids[i], ids[j]]);
      for (let run = 0; run < 200; run++) {
        const exclusions = allPairs.filter(() => rng() < 0.35);
        const possible = existsValid(ids, exclusions);
        if (possible) {
          assertRules(ids, exclusions, drawPairs(ids, exclusions, rng));
        } else {
          expect(() => drawPairs(ids, exclusions, rng)).toThrow(DrawError);
        }
      }
    }
  });

  it("rejects groups smaller than 3", () => {
    expect(() => drawPairs(people(2))).toThrow(DrawError);
    expect(() => drawPairs(people(1))).toThrow(DrawError);
  });

  it("reports an impossible draw (3 people, one couple)", () => {
    expect(() => drawPairs(["a", "b", "c"], [["a", "b"]])).toThrow(/impossible|nobody/);
  });

  it("is random: every possible giftee shows up for each person", () => {
    const ids = people(6);
    const seen = new Map(ids.map((id) => [id, new Set<string>()]));
    const rng = seeded(4);
    for (let run = 0; run < 1000; run++) {
      for (const p of drawPairs(ids, [], rng)) seen.get(p.santa)!.add(p.giftee);
    }
    for (const id of ids) expect(seen.get(id)!.size).toBe(5);
  });
});

describe("validateDraw", () => {
  const ids = ["a", "b", "c", "d"];
  it("catches self, swaps, duplicates and exclusions", () => {
    expect(validateDraw(ids, [], [
      { santa: "a", giftee: "a" }, { santa: "b", giftee: "c" }, { santa: "c", giftee: "d" }, { santa: "d", giftee: "b" },
    ])).toMatch(/themselves/);
    expect(validateDraw(ids, [], [
      { santa: "a", giftee: "b" }, { santa: "b", giftee: "a" }, { santa: "c", giftee: "d" }, { santa: "d", giftee: "c" },
    ])).toMatch(/each other/);
    expect(validateDraw(ids, [], [
      { santa: "a", giftee: "b" }, { santa: "b", giftee: "c" }, { santa: "c", giftee: "b" }, { santa: "d", giftee: "a" },
    ])).toMatch(/receives/);
    expect(validateDraw(ids, [["a", "b"]], [
      { santa: "a", giftee: "b" }, { santa: "b", giftee: "c" }, { santa: "c", giftee: "d" }, { santa: "d", giftee: "a" },
    ])).toMatch(/exclusion/);
    expect(validateDraw(ids, [], [
      { santa: "a", giftee: "b" }, { santa: "b", giftee: "c" }, { santa: "c", giftee: "d" }, { santa: "d", giftee: "a" },
    ])).toBeNull();
  });
});
