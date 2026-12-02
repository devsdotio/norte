/** Vehicle capability tiers — maps to docs/PRODUCT.md */
export const VehicleTier = {
  MicroMobility: 1,
  MotoFleet: 2,
  LocalUtility: 3,
  FourWheel: 4,
} as const;
export type VehicleTier = (typeof VehicleTier)[keyof typeof VehicleTier];

/** Customer-facing service brands */
export const ServiceVertical = {
  Pabili: "pabili",
  Padeliver: "padeliver",
  Sakay: "sakay",
  Barkada: "barkada",
} as const;
export type ServiceVertical = (typeof ServiceVertical)[keyof typeof ServiceVertical];

/** @deprecated Use ServiceVertical — alias for older references */
export const LegacyServiceVertical = {
  FoodMart: "pabili",
  Padala: "padeliver",
} as const;

export const UserRole = {
  Customer: "customer",
  Driver: "driver",
  Merchant: "merchant",
  Admin: "admin",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

/** Rider KYC queue — matches `rider_profiles.kyc_status` */
export const KycStatus = {
  /** Docs/unit details not submitted yet; hidden from the admin queue. */
  Draft: "draft",
  Pending: "pending",
  Approved: "approved",
  Rejected: "rejected",
  Resubmit: "resubmit",
  /** Blocked by ops: cannot edit, resubmit, go online or accept errands. */
  Suspended: "suspended",
} as const;
export type KycStatus = (typeof KycStatus)[keyof typeof KycStatus];

export const DevelopmentPhase = {
  Phase1: 1,
  Phase2: 2,
} as const;
export type DevelopmentPhase = (typeof DevelopmentPhase)[keyof typeof DevelopmentPhase];

/** Pabili vs pickup-only errand */
export const RequestKind = {
  Pabili: "pabili",
  Padeliver: "padeliver",
} as const;
export type RequestKind = (typeof RequestKind)[keyof typeof RequestKind];

/**
 * How goods and delivery are settled — docs/PAYMENTS.md
 */
export const SettlementMode = {
  /** Rider pays store; customer reimburses goods + fees at door */
  RiderFrontsCod: "rider_fronts_cod",
  /** Customer prefunds rider or pays store before purchase */
  CustomerPrefundRider: "customer_prefund_rider",
  /** Padeliver: goods already paid; delivery fee at door */
  CustomerPaidSeller: "customer_paid_seller",
} as const;
export type SettlementMode = (typeof SettlementMode)[keyof typeof SettlementMode];

export const ErrandStatus = {
  Draft: "draft",
  AwaitingRider: "awaiting_rider",
  AwaitingConfirm: "awaiting_confirm",
  Confirmed: "confirmed",
  Purchasing: "purchasing",
  PickingUp: "picking_up",
  InTransit: "in_transit",
  Delivered: "delivered",
  Cancelled: "cancelled",
  Disputed: "disputed",
} as const;
export type ErrandStatus = (typeof ErrandStatus)[keyof typeof ErrandStatus];