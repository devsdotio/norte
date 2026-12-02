/**
 * Formats typed digits as YYYY-MM-DD while the person types, so they enter a
 * date as printed on a card without remembering where the dashes go.
 * Non-digits are dropped; at most 8 digits are kept.
 */
export function formatDateDigits(text: string): string {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  if (digits.length <= 4) return digits;
  if (digits.length <= 6) return `${digits.slice(0, 4)}-${digits.slice(4)}`;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6)}`;
}
