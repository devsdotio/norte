import type { IconName } from "@/components/kit";

/** Vehicle tier names and icons, shared by the customer and rider screens. */
export const TIER: Record<number, { label: string; icon: IconName }> = {
  1: { label: "Micro mobility", icon: "bicycle" },
  2: { label: "Moto", icon: "speedometer-outline" },
  3: { label: "Local utility", icon: "bus-outline" },
  4: { label: "Four wheel", icon: "car-outline" },
};
