import { describe, expect, it } from "vitest";
import { MusicController, type Sound, type Store } from "./music";

function setup(saved: string | null = null) {
  const log: string[] = [];
  let value = saved;
  const sound: Sound = { play: () => log.push("play"), stop: () => log.push("stop") };
  const store: Store = { get: () => value, set: (v) => void (value = v) };
  return { m: new MusicController(sound, store), log, saved: () => value };
}

describe("music", () => {
  it("is on by default and starts on the first tap", () => {
    const { m, log } = setup();
    expect(m.on).toBe(true);
    expect(log).toEqual([]);
    m.pageGesture();
    expect(log).toEqual(["play"]);
    m.pageGesture();
    expect(log).toEqual(["play"]); // only once
  });

  it("turning it off stops the sound and later taps never restart it", () => {
    const { m, log, saved } = setup();
    m.pageGesture();
    expect(m.toggle()).toBe(false);
    expect(log).toEqual(["play", "stop"]);
    expect(m.isPlaying).toBe(false);
    m.pageGesture();
    m.pageGesture();
    expect(log).toEqual(["play", "stop"]);
    expect(saved()).toBe("off");
  });

  it("pressing the button first (before any other tap) turns it off for good", () => {
    const { m, log } = setup();
    m.toggle();
    m.pageGesture();
    expect(m.on).toBe(false);
    expect(log).toEqual(["stop"]);
    expect(m.isPlaying).toBe(false);
  });

  it("off is remembered on the next visit", () => {
    const { m, log } = setup("off");
    expect(m.on).toBe(false);
    m.pageGesture();
    expect(log).toEqual([]);
    expect(m.toggle()).toBe(true);
    expect(log).toEqual(["play"]);
  });

  it("button state and sound always match", () => {
    const { m } = setup();
    m.pageGesture();
    for (let i = 0; i < 6; i++) {
      m.toggle();
      expect(m.isPlaying).toBe(m.on);
    }
  });
});
