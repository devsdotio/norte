import { pesoFromCentavos as peso } from "../shared/money";

/** Job-card line for a capped errand. */
export function newCustomerSpendLine(capCentavos: number): string {
  return `New customer: spend up to ${peso(capCentavos)}`;
}

/** Confirm text before a receipt over the cap is sent. */
export function overCapConfirmMessage(capCentavos: number): string {
  return `This is over the ${peso(capCentavos)} limit for a new customer. If the customer doesn't pay, Norte can't cover the difference.`;
}
