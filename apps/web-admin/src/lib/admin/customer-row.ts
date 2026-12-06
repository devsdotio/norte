import { customerNeedsPinReview } from "@norte/shared";

/*
 * Pure mapping for the Customers page (F1.2). Kept apart from customers.ts,
 * which needs the server-only Supabase client, so it can be unit tested.
 */

export type CustomerStatus = "active" | "suspended";

/** One row of `admin_customers(p_admin_id)` (20251206120000). */
export type AdminCustomerDbRow = {
  id: string;
  display_name: string | null;
  phone: string | null;
  created_at: string;
  customer_status: string;
  delivered_count: number;
  at_fault_cancel_count: number;
  wrong_pin_reports: number;
};

export type CustomerRow = {
  id: string;
  name: string;
  phone: string | null;
  joinedAt: string;
  status: CustomerStatus;
  delivered: number;
  /** Cancel cases ops settled as the customer's fault (no-show, fake order). */
  noShows: number;
  wrongPins: number;
  /** Wrong-pin reports reached `payment_settings.wrong_pin_flag_reports`. */
  flagged: boolean;
};

export const CUSTOMER_NO_NAME = "No name yet";

/** Mirrors `admin_set_customer_status`, which refuses a shorter suspend reason. */
export const CUSTOMER_SUSPEND_REASON_MIN_CHARS = 10;

export function mapCustomerRow(raw: AdminCustomerDbRow, threshold: number): CustomerRow {
  const wrongPins = Number(raw.wrong_pin_reports ?? 0);
  return {
    id: raw.id,
    name: raw.display_name?.trim() || CUSTOMER_NO_NAME,
    phone: raw.phone ?? null,
    joinedAt: raw.created_at,
    status: raw.customer_status === "suspended" ? "suspended" : "active",
    delivered: Number(raw.delivered_count ?? 0),
    noShows: Number(raw.at_fault_cancel_count ?? 0),
    wrongPins,
    flagged: customerNeedsPinReview(wrongPins, threshold),
  };
}
