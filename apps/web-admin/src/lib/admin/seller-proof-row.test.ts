import { describe, expect, it } from "vitest";

import { sellerProofView } from "./seller-proof-row";

describe("sellerProofView", () => {
  it("keeps the customer's note and the screenshot link", () => {
    expect(sellerProofView("  Order #1234, under Maria  ", "e1/seller.jpg", "https://signed")).toEqual({
      note: "Order #1234, under Maria",
      url: "https://signed",
      screenshotGone: false,
    });
  });

  it("a note alone is enough", () => {
    expect(sellerProofView("Paid by GCash, ref 9876", null, null)).toEqual({
      note: "Paid by GCash, ref 9876",
      url: null,
      screenshotGone: false,
    });
  });

  it("says when a screenshot was sent but can no longer be opened (removed after 90 days, or the link failed)", () => {
    expect(sellerProofView(null, "e1/seller.jpg", null)).toEqual({ note: null, url: null, screenshotGone: true });
  });

  it("treats a blank note as no note", () => {
    expect(sellerProofView("   ", "e1/seller.jpg", "https://signed").note).toBeNull();
  });
});
