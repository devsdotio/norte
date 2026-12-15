/** What ops sees of a rider's store receipt. */
export type ReceiptView = {
  goodsCentavos: number;
  /** How far the receipt is above the customer's budget; 0 when it isn't. */
  overBudgetCentavos: number;
  /** Signed photo link, or null when it couldn't be made. */
  url: string | null;
};

export function receiptView(goodsCentavos: number, budgetCentavos: number, url: string | null): ReceiptView {
  return { goodsCentavos, overBudgetCentavos: Math.max(0, goodsCentavos - budgetCentavos), url };
}
