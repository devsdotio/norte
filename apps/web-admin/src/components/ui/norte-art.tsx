import { cn } from "@/lib/utils";

import delivery from "../../../../../packages/shared/src/brand/assets/animations/norte-delivery.svg";
import empty from "../../../../../packages/shared/src/brand/assets/animations/norte-empty.svg";
import iconFinding from "../../../../../packages/shared/src/brand/assets/animations/norte-icon-finding.svg";
import offline from "../../../../../packages/shared/src/brand/assets/animations/norte-offline.svg";
import pay from "../../../../../packages/shared/src/brand/assets/animations/norte-pay.svg";
import tracking from "../../../../../packages/shared/src/brand/assets/animations/norte-tracking.svg";
import verified from "../../../../../packages/shared/src/brand/assets/animations/norte-verified.svg";

const ART = { delivery, empty, iconFinding, offline, pay, tracking, verified };

export type NorteArtName = keyof typeof ART;

/**
 * Norte's animated drawings. The SVGs animate themselves and hold still when the OS asks for reduced motion.
 * Decorative: the text beside one says what it means.
 */
export function NorteArt({ name, className }: { name: NorteArtName; className?: string }) {
  // next/image doesn't optimize SVG.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={ART[name].src} alt="" className={cn("aspect-square shrink-0", className)} />;
}
