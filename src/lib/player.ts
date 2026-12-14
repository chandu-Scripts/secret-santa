/** A spin the player just made on this page, tied to who made it. */
export type LocalSpin = { owner: string; giftee: string };

/**
 * What the slot reel should land on for the person logged in now.
 * A spin made by someone else on this page (before a log out and a
 * log in with another code) never counts, and a saved result is shown
 * without replaying the reel.
 */
export function reelResult(me: string | null, spin: LocalSpin | null): string | null {
  if (!me || !spin) return null;
  return spin.owner === me ? spin.giftee : null;
}

/** Show the gift card straight away when the server says this person already spun. */
export function showGiftCard(
  state: { me: string; spun: boolean; giftee: string | null } | null,
  spin: LocalSpin | null,
  revealed: boolean,
): boolean {
  if (!state || !state.spun || !state.giftee) return false;
  const mine = reelResult(state.me, spin);
  return !mine || revealed;
}
