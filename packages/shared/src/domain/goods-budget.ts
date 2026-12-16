import { RequestKind, SettlementMode } from "./enums";
import { floatReserveCentavos } from "./money";

/**
 * F6.5 — the most a rider may spend on goods without asking: 110% of the customer's budget (the same reserve as
 * the float, `float_reserve_centavos`), or a larger amount the customer (or ops) approved. Mirrors
 * `public.errand_goods_limit_centavos` (20251218090000).
 */
export function goodsLimitCentavos(budgetCentavos: number, approvedCentavos: number | null): number {
  return Math.max(floatReserveCentavos(budgetCentavos), approvedCentavos ?? 0);
}

/**
 * Whether a receipt total needs the customer's OK first. Only when the rider spends their own cash on goods the
 * customer will pay back (Pabili, not already paid to the seller).
 */
export function needsBudgetApproval(input: {
  kind: RequestKind;
  settlementMode: SettlementMode;
  totalCentavos: number;
  budgetCentavos: number;
  approvedCentavos: number | null;
}): boolean {
  if (input.kind !== RequestKind.Pabili || input.settlementMode === SettlementMode.CustomerPaidSeller) return false;
  return input.totalCentavos > goodsLimitCentavos(input.budgetCentavos, input.approvedCentavos);
}
