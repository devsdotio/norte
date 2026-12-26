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

/** ₱ with centavos: budgets and vouchers are exact amounts. */
export function formatPeso(centavos: number): string {
  return `₱${(centavos / 100).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** YYYY-MM-DD in Asia/Manila (date inputs' `min`). */
export function manilaDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Manila", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** First day of the Asia/Manila month, `ahead` months from now: the budget key. */
export function manilaMonth(ahead = 0, now: Date = new Date()): string {
  const [year, month] = manilaDate(now).split("-").map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 1 + ahead, 1)).toISOString().slice(0, 10);
}

export type RulesForm = {
  welcomeFacePhp: string;
  welcomeCount: string;
  welcomeDays: string;
  comeBackFacePhp: string;
  comeBackDays: string;
  everyTenthCapPhp: string;
  everyTenthDays: string;
  minGoodsPhp: string;
  pairDailyLimit: string;
  promoTriesPerHour: string;
  riderDailyCountedLimit: string;
};

/** What each rule is called on the Promos page, in the order it is shown. */
export const RULE_LABELS: [keyof RulesForm, string][] = [
  ["welcomeFacePhp", "Welcome amount (₱)"],
  ["welcomeCount", "Welcome vouchers"],
  ["welcomeDays", "Welcome lasts (days)"],
  ["comeBackFacePhp", "Come-back amount (₱)"],
  ["comeBackDays", "Come-back lasts (days)"],
  ["everyTenthCapPhp", "Every 10th: most off (₱)"],
  ["everyTenthDays", "Every 10th lasts (days)"],
  ["minGoodsPhp", "Smallest Shop order that counts (₱)"],
  ["pairDailyLimit", "Counted per customer–rider pair a day"],
  ["riderDailyCountedLimit", "Counted per rider a day"],
  ["promoTriesPerHour", "Wrong codes per hour"],
];

/** Field → RPC key, label, peso or whole number, and range: the reward_rules checks (smallest Shop order capped at ₱100,000 here). */
const RULE_FIELDS: [keyof RulesForm, string, string, "peso" | "int", number, number][] = [
  ["welcomeFacePhp", "welcome_face_centavos", "Welcome amount", "peso", 0, 1000],
  ["welcomeCount", "welcome_count", "Welcome vouchers", "int", 0, 10],
  ["welcomeDays", "welcome_days", "Welcome lasts (days)", "int", 1, 365],
  ["comeBackFacePhp", "come_back_face_centavos", "Come-back amount", "peso", 0, 1000],
  ["comeBackDays", "come_back_days", "Come-back lasts (days)", "int", 1, 365],
  ["everyTenthCapPhp", "every_tenth_cap_centavos", "Every 10th: most off", "peso", 0, 1000],
  ["everyTenthDays", "every_tenth_days", "Every 10th lasts (days)", "int", 1, 365],
  ["minGoodsPhp", "min_goods_centavos", "Smallest Shop order that counts", "peso", 0, 100000],
  ["pairDailyLimit", "pair_daily_limit", "Counted per customer–rider pair a day", "int", 1, 50],
  ["promoTriesPerHour", "promo_tries_per_hour", "Wrong codes per hour", "int", 1, 50],
  ["riderDailyCountedLimit", "rider_daily_counted_limit", "Counted per rider a day", "int", 1, 100],
];

export function parseRulesForm(form: RulesForm): { rules?: Record<string, number>; error?: string } {
  const rules: Record<string, number> = {};
  for (const [field, key, label, kind, min, max] of RULE_FIELDS) {
    const text = form[field].trim().replace(/,/g, "");
    const n = kind === "int" ? (/^\d+$/.test(text) ? Number(text) : NaN) : /^\d+(\.\d{1,2})?$/.test(text) ? Number(text) : NaN;
    if (!Number.isFinite(n) || n < min || n > max) {
      return { error: `${label}: enter ${kind === "peso" ? `₱${min}–₱${max}` : `${min}–${max}`}.` };
    }
    rules[key] = kind === "peso" ? Math.round(n * 100) : n;
  }
  return { rules };
}
