import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

import { uiDepth, uiSheen, uiType } from "@norte/shared";

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/**
 * tailwind-merge that knows the design-token classes, so `bg-primary
 * bg-sheen-dark` keeps both (colour + sheen image) and `text-caption text-ink`
 * keeps both (size + colour).
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "bg-image": [{ "bg-sheen": Object.keys(uiSheen) }],
      "font-size": [{ text: Object.keys(uiType) }],
      shadow: [{ shadow: [...Object.keys(uiDepth).map(kebab), "soft"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
