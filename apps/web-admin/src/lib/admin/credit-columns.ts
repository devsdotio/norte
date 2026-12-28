/**
 * Columns the admin reads for online top-ups (F6.3, ADR-066). Kept apart from credit.ts (server-only) so
 * credit-columns.test.ts can check them against the migrations: a renamed column fails the test, not the page.
 */
export const ONLINE_TOPUP_SELECT = `
  id, rider_id, amount_centavos, status, provider_payment_id, paid_at, paid_amount_centavos, paid_currency,
  fee_centavos, flag, resolved_note, created_at,
  rider:profiles!rider_credit_topups_rider_id_fkey ( display_name, phone )
`;

/** Columns read from `payment_reconciliation_items`. */
export const RECONCILIATION_ITEM_SELECT =
  "id, kind, provider_payment_id, topup_id, provider_amount_centavos, norte_amount_centavos, created_at";
