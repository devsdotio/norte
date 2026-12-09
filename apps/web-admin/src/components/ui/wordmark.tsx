import type { LogoVariant } from "@norte/shared";
import { cn } from "@/lib/utils";
import { LogoMark } from "./logo-mark";

/**
 * Lockup: the winged-F mark, then "norte" with the coral dot (same as the mobile
 * sign-in hero). Pick the mark variant for the surface: color on light,
 * onDark on Graphite Navy, onBlue on Electric Blue.
 */
export function Wordmark({
  className,
  as: Tag = "p",
  variant = "color",
}: {
  className?: string;
  as?: "p" | "span";
  variant?: LogoVariant;
}) {
  return (
    <Tag className={cn("flex items-end font-display text-2xl font-extrabold tracking-tight", className)}>
      {/* ~1.3x the cap height, sitting on the text baseline. */}
      <LogoMark variant={variant} decorative className="mb-[0.2em] mr-2 h-[0.95em]" />
      norte
      <span aria-hidden className="mb-1.5 ml-1 h-2 w-2 rounded-full bg-brand-coral" />
    </Tag>
  );
}
