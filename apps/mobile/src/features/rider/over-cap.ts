import { pesoFromCentavos as peso } from "../shared/money";

/**
 * F1.2 — a new customer's rider-fronted Pabili records the goods cap it was
 * made under (`errands.goods_cap_centavos`, null = no cap). A receipt over it
 * needs the rider's confirmation, same rule as `rider_submit_receipt`.
 */
export function isOverGoodsCap(goodsTotalCentavos: number, capCentavos: number | null): boolean {
  return capCentavos != null && goodsTotalCentavos > capCentavos;
}

/** Job-card line for a capped errand. */
export function newCustomerSpendLine(capCentavos: number): string {
  return `New customer: spend up to ${peso(capCentavos)}`;
}

/** Confirm text before a receipt over the cap is sent. */
export function overCapConfirmMessage(capCentavos: number): string {
  return `This is over the ${peso(capCentavos)} limit for a new customer. If the customer doesn't pay, Norte can't cover the difference.`;
}
