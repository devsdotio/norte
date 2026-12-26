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
      shadow: [{ shadow: ["rim"] }],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** 639627940674 → +63 962 794 0674; anything else is shown as stored. */
export function formatPhone(phone: string) {
  const m = /^63(\d{3})(\d{3})(\d{4})$/.exec(phone.replace(/\D/g, ""));
  return m ? `+63 ${m[1]} ${m[2]} ${m[3]}` : phone;
}
