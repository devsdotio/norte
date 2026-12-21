/** Voucher rows from `admin_search_vouchers` (F9.1). Pure, so it is tested without a server. */

export type AdminVoucherDbRow = {
  id: string;
  customer_id: string;
  customer_name: string | null;
  customer_phone: string | null;
  kind: string;
  status: string;
  face_centavos: number;
  percent_off: number | null;
  applied_centavos: number | null;
  promo_code: string | null;
  errand_id: string | null;
  issued_at: string;
  expires_at: string;
  reserved_at: string | null;
  spent_at: string | null;
  released_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
};

export type AdminVoucherRow = {
  id: string;
  customerName: string;
  customerPhone: string | null;
  kind: string;
  status: string;
  faceCentavos: number;
  percentOff: number | null;
  appliedCentavos: number | null;
  promoCode: string | null;
  errandId: string | null;
  issuedAt: string;
  expiresAt: string;
  /** What happened last, for the history column: "Used on an order", "Voided: duplicate account"… */
  history: string;
  canVoid: boolean;
};

export const VOID_REASON_MIN_CHARS = 5;

export function mapVoucherRow(r: AdminVoucherDbRow): AdminVoucherRow {
  const history =
    r.status === "void"
      ? `Voided: ${r.void_reason ?? ""}`.trim()
      : r.status === "spent"
        ? "Used on an order"
        : r.status === "reserved"
          ? "On an open order"
          : r.status === "expired"
            ? "Expired unused"
            : r.released_at
              ? "Given back after a cancelled order"
              : "Not used yet";
  return {
    id: r.id,
    customerName: r.customer_name?.trim() || "No name yet",
    customerPhone: r.customer_phone,
    kind: r.kind,
    status: r.status,
    faceCentavos: Number(r.face_centavos),
    percentOff: r.percent_off,
    appliedCentavos: r.applied_centavos == null ? null : Number(r.applied_centavos),
    promoCode: r.promo_code,
    errandId: r.errand_id,
    issuedAt: r.issued_at,
    expiresAt: r.expires_at,
    history,
    canVoid: r.status === "issued",
  };
}
