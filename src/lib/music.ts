/**
 * Music on/off logic, kept apart from the Web Audio code so it can be tested.
 *
 * Rules:
 * - On by default; "off" is remembered on the device.
 * - Phones only allow sound after a tap, so the first tap anywhere starts it,
 *   once. A tap on the Music button itself never counts as that first tap.
 * - After the person turns it off, no tap anywhere starts it again; only the
 *   Music button does.
 */
export interface Sound {
  play(): void; // must be called inside a tap/key handler the first time
  stop(): void; // silences everything already scheduled
}

export interface Store {
  get(): string | null;
  set(v: string): void;
}

export class MusicController {
  private wanted: boolean;
  private playing = false;
  private autoStartUsed = false;
  constructor(
    private sound: Sound,
    private store: Store,
  ) {
    this.wanted = store.get() !== "off";
  }

  get on() {
    return this.wanted;
  }

  get isPlaying() {
    return this.playing;
  }

  /** Any tap or key press on the page outside the Music button. */
  pageGesture() {
    if (this.autoStartUsed) return;
    this.autoStartUsed = true;
    if (this.wanted && !this.playing && this.store.get() !== "off") {
      this.sound.play();
      this.playing = true;
    }
  }

  /** The Music button. Returns the new on/off value. */
  toggle(): boolean {
    this.autoStartUsed = true; // the person decided; no more auto start
    this.wanted = !this.wanted;
    this.store.set(this.wanted ? "on" : "off");
    if (this.wanted) {
      if (!this.playing) this.sound.play();
      this.playing = true;
    } else {
      this.sound.stop();
      this.playing = false;
    }
    return this.wanted;
  }

  dispose() {
    if (this.playing) this.sound.stop();
    this.playing = false;
  }
}
