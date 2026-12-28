/**
 * What ops sees of a Padeliver seller-paid proof (F3.4, `errand_seller_proofs`, 20251205090000): the customer's
 * payment screenshot and/or note, so a "the shop says it wasn't paid" dispute can be checked. Screenshots go with
 * the other order photos after 90 days (F7.7); the row and its note stay.
 */
export type SellerProofView = {
  note: string | null;
  /** Signed screenshot link, or null when there is none or it couldn't be made. */
  url: string | null;
  /** A screenshot was sent but can't be opened now (removed after 90 days, or the link failed). */
  screenshotGone: boolean;
};

export function sellerProofView(
  note: string | null,
  storagePath: string | null,
  url: string | null,
): SellerProofView {
  const trimmed = note?.trim() ?? "";
  return { note: trimmed === "" ? null : trimmed, url, screenshotGone: storagePath != null && url == null };
}
