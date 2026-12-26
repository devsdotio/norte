import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

import { uiType } from "@norte/shared";

/**
 * tailwind-merge that knows the design-token classes, so `text-caption
 * text-ink` keeps both (size + colour).
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: Object.keys(uiType) }],
      shadow: [{ shadow: ["rim", "well"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
