/**
 * Turns whatever the person typed or pasted into a member code (6 letters
 * and digits, upper case). People often paste the whole WhatsApp invite,
 * where the code is written as *K7QH2M*, so look for that first.
 */
export function extractCode(raw: string): string {
  const text = raw.toUpperCase();
  const starred = text.match(/\*\s*([A-Z0-9]{6})\s*\*/);
  if (starred) return starred[1];
  const afterWord = text.match(/CODE\s*[:\-]?\s*([A-Z0-9]{6})(?![A-Z0-9])/);
  if (afterWord) return afterWord[1];
  return text.replace(/[^A-Z0-9]/g, "").slice(0, 6);
}
