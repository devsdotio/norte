import { brandColors } from "@norte/shared";

import type { MapPinKind } from "./map-html";

/** Drop-off and rider (the GPS marker on both sides) coral, store/pickup blue (brand tokens only). */
export const PIN_COLORS: Record<MapPinKind, string> = {
  dropoff: brandColors.sunsetCoral,
  pickup: brandColors.electricBlue,
  rider: brandColors.sunsetCoral,
};
