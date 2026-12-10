import { brandColors } from "@norte/shared";

import type { MapPinKind } from "./map-html";

/** Drop-off coral, store/pickup blue, rider graphite (brand tokens only). */
export const PIN_COLORS: Record<MapPinKind, string> = {
  dropoff: brandColors.sunsetCoral,
  pickup: brandColors.electricBlue,
  rider: brandColors.graphiteNavy,
};
