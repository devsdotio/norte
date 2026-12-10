import { logoMark, logoVariants, type LogoLayer, type LogoVariant } from "@norte/shared";
import { cn } from "@/lib/utils";

const LAYERS = Object.keys(logoMark.paths) as LogoLayer[];

type LogoMarkProps = {
  /** color on light surfaces, onBlue / onDark on Electric Blue / Graphite Navy, mono = currentColor. */
  variant?: LogoVariant;
  /** Size with Tailwind height classes (e.g. "h-6"); width follows the aspect ratio. */
  className?: string;
  /** Set when the mark sits next to the "norte" text, so screen readers hear the name once. */
  decorative?: boolean;
};

/** The Norte winged-F emblem, drawn from the shared path data in @norte/shared. */
export function LogoMark({ variant = "color", className, decorative = false }: LogoMarkProps) {
  const fills = logoVariants[variant];
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={logoMark.viewBox}
      className={cn("h-6 w-auto shrink-0", className)}
      style={{ aspectRatio: logoMark.aspectRatio }}
      {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": "Norte" })}
    >
      {LAYERS.map((layer) => (
        <path key={layer} fill={fills[layer]} d={logoMark.paths[layer]} />
      ))}
    </svg>
  );
}
