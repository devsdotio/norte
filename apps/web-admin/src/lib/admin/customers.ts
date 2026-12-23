import { fetchWrongPinThreshold } from "@/lib/admin/credit";
import { assertAdmin } from "@/lib/admin/session";
import { createServiceClient } from "@/lib/supabase/server";

import { mapCustomerRow, type AdminCustomerDbRow, type CustomerRow, type CustomerStatus } from "./customer-row";

/*
 * Customers (F1.2). Reads use the service role after `assertAdmin()`; status
 * changes only through `admin_set_customer_status`, which logs every change in
 * `customer_status_events` (ADR-016).
 */

export { mapCustomerRow, type CustomerRow, type CustomerStatus } from "./customer-row";

export type CustomerStatusEvent = {
  id: string;
  from: CustomerStatus;
  to: CustomerStatus;
  reason: string | null;
  createdAt: string;
};

/** History rows shown per customer in the table. */
const EVENTS_PER_CUSTOMER = 6;

/**
 * Newest customers shown. The RPC sorts newest first; a fixed cap keeps the page and the history lookup
 * (one id per row in the URL) bounded, where PostgREST would otherwise cut the list at 1,000 without saying
 * so (audit 2026-12-21).
 */
export const CUSTOMERS_SHOWN = 300;

/** Everyone who is a customer or has ordered (`admin_customers`), flagged by the settings threshold. */
export async function fetchCustomers(): Promise<{ rows: CustomerRow[]; more: boolean }> {
  const admin = await assertAdmin();
  const [threshold, result] = await Promise.all([
    fetchWrongPinThreshold(),
    createServiceClient().rpc("admin_customers", { p_admin_id: admin.userId }).limit(CUSTOMERS_SHOWN + 1),
  ]);

  if (result.error) {
    throw new Error(result.error.message);
  }
  const data = (result.data ?? []) as AdminCustomerDbRow[];
  return {
    rows: data.slice(0, CUSTOMERS_SHOWN).map((row) => mapCustomerRow(row, threshold)),
    more: data.length > CUSTOMERS_SHOWN,
  };
}

/** Recent suspend / reinstate events per customer, newest first. */
export async function fetchCustomerStatusEvents(
  customerIds: string[],
): Promise<Map<string, CustomerStatusEvent[]>> {
  await assertAdmin();
  const byCustomer = new Map<string, CustomerStatusEvent[]>();
  if (customerIds.length === 0) return byCustomer;

  const { data, error } = await createServiceClient()
    .from("customer_status_events")
    .select("id, customer_id, from_status, to_status, reason, created_at")
    .in("customer_id", customerIds)
    .order("created_at", { ascending: false })
    .limit(customerIds.length * EVENTS_PER_CUSTOMER);

  if (error) {
    throw new Error(error.message);
  }
  for (const row of data ?? []) {
    const id = row.customer_id as string;
    const list = byCustomer.get(id) ?? [];
    if (list.length >= EVENTS_PER_CUSTOMER) continue;
    list.push({
      id: row.id as string,
      from: row.from_status === "suspended" ? "suspended" : "active",
      to: row.to_status === "suspended" ? "suspended" : "active",
      reason: (row.reason as string | null) ?? null,
      createdAt: row.created_at as string,
    });
    byCustomer.set(id, list);
  }
  return byCustomer;
}

/** Suspend (reason ≥ 10 characters, checked by the RPC too) or reinstate a customer. */
export async function setCustomerStatus(
  customerId: string,
  status: CustomerStatus,
  reason: string | null,
): Promise<void> {
  const admin = await assertAdmin();
  const { error } = await createServiceClient().rpc("admin_set_customer_status", {
    p_admin_id: admin.userId,
    p_customer_id: customerId,
    p_status: status,
    p_reason: reason?.trim() || null,
  });

  if (error) {
    throw new Error(error.message);
  }
}
