/** Vehicle capability tiers — maps to docs/PRODUCT.md */
export const VehicleTier = {
  MicroMobility: 1,
  MotoFleet: 2,
  LocalUtility: 3,
  FourWheel: 4,
} as const;
export type VehicleTier = (typeof VehicleTier)[keyof typeof VehicleTier];

export const ServiceVertical = {
  FoodMart: "food_mart",
  Padala: "padala",
  Sakay: "sakay",
  Barkada: "barkada",
} as const;
export type ServiceVertical = (typeof ServiceVertical)[keyof typeof ServiceVertical];

export const UserRole = {
  Customer: "customer",
  Driver: "driver",
  Merchant: "merchant",
  Admin: "admin",
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const DevelopmentPhase = {
  Phase1: 1,
  Phase2: 2,
} as const;
export type DevelopmentPhase = (typeof DevelopmentPhase)[keyof typeof DevelopmentPhase];