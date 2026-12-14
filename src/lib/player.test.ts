import { describe, expect, it } from "vitest";
import { reelResult, showGiftCard, type LocalSpin } from "./player";

describe("switching codes on the same phone", () => {
  const chanduSpin: LocalSpin = { owner: "Chandu", giftee: "Asha" };

  it("never replays the previous person's spin for the next person", () => {
    expect(reelResult("Pavan", chanduSpin)).toBeNull();
  });

  it("next person who has not spun sees the Spin button, not a gift card", () => {
    const pavan = { me: "Pavan", spun: false, giftee: null };
    expect(showGiftCard(pavan, chanduSpin, true)).toBe(false);
    expect(reelResult(pavan.me, chanduSpin)).toBeNull();
  });

  it("someone who already spun sees their saved name once, with no reel", () => {
    const back = { me: "Chandu", spun: true, giftee: "Asha" };
    expect(showGiftCard(back, null, false)).toBe(true);
    expect(reelResult(back.me, null)).toBeNull();
  });

  it("own fresh spin plays the reel, then shows the card", () => {
    const me = { me: "Chandu", spun: true, giftee: "Asha" };
    expect(reelResult("Chandu", chanduSpin)).toBe("Asha");
    expect(showGiftCard(me, chanduSpin, false)).toBe(false);
    expect(showGiftCard(me, chanduSpin, true)).toBe(true);
  });

  it("logged out shows nothing", () => {
    expect(reelResult(null, chanduSpin)).toBeNull();
    expect(showGiftCard(null, chanduSpin, true)).toBe(false);
  });
});
