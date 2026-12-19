import { describe, expect, it } from "vitest";
import { extractCode } from "./code";

describe("extractCode", () => {
  it("keeps a typed code and makes it upper case", () => {
    expect(extractCode("k7qh2m")).toBe("K7QH2M");
    expect(extractCode("K7Q")).toBe("K7Q");
  });

  it("drops spaces, dashes and the WhatsApp bold stars", () => {
    expect(extractCode(" K7QH2M ")).toBe("K7QH2M");
    expect(extractCode("*K7QH2M*")).toBe("K7QH2M");
    expect(extractCode("K7Q-H2M")).toBe("K7QH2M");
    expect(extractCode("K7Q H2M")).toBe("K7QH2M");
  });

  it("stops at 6 characters when someone keeps typing", () => {
    expect(extractCode("K7QH2MX")).toBe("K7QH2M");
  });

  it("finds the code inside the whole pasted invite", () => {
    const invite =
      "🎅 Hi Asha! You're in our Secret Santa (Office 2026).\n\nOpen https://example.app and enter your code: *K7QH2M*\n\nSpin to find out who you're gifting. Keep it secret! 🤫🎁";
    expect(extractCode(invite)).toBe("K7QH2M");
  });

  it("finds the code after 'code:' when the stars were lost", () => {
    const invite = "Open https://example.app and enter your code: K7QH2M\n\nSpin to find out who you're gifting.";
    expect(extractCode(invite)).toBe("K7QH2M");
  });

  it("finds the code in the newer invite text too", () => {
    const invite =
      "🎅 Hi Asha! You're in our Secret Santa (Office 2026).\n\nOpen https://example.app and enter your code: K7QH2M\n\nYour code works in one browser only, so open the link in the same app every time. Want it on your home screen? Add it first, then enter the code there.";
    expect(extractCode(invite)).toBe("K7QH2M");
  });

  it("returns an empty string for nothing useful", () => {
    expect(extractCode("")).toBe("");
    expect(extractCode("   **  ")).toBe("");
  });
});
