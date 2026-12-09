import {
  logoMark,
  logoVariants,
  type LogoLayer,
  type LogoVariant,
} from "@norte/shared";
import { Platform } from "react-native";
import Svg, { Path } from "react-native-svg";

const LAYERS = Object.keys(logoMark.paths) as LogoLayer[];

type LogoMarkProps = {
  /** color on light surfaces, onBlue / onDark on Electric Blue / Graphite Navy, mono = `color`. */
  variant?: LogoVariant;
  /** Width in points; height follows the mark's aspect ratio. */
  size: number;
  /** Fill for the mono variant (defaults to the inherited currentColor). */
  color?: string;
  /** Hide from screen readers when "norte" text sits next to the mark. */
  decorative?: boolean;
};

/** The Norte winged-F emblem, drawn from the shared path data in @norte/shared. */
export function LogoMark({
  variant = "color",
  size,
  color,
  decorative = false,
}: LogoMarkProps) {
  const fills = logoVariants[variant];
  const fillFor = (layer: LogoLayer) =>
    variant === "mono" && color ? color : fills[layer];
  // On web react-native-svg hands props straight to the <svg> element, so it needs ARIA attributes; the RN
  // accessibility props would end up as unknown DOM attributes (React warns about each one).
  const a11y =
    Platform.OS === "web"
      ? decorative
        ? { "aria-hidden": true }
        : { role: "img" as const, "aria-label": "Norte" }
      : {
          accessible: !decorative,
          accessibilityRole: decorative ? undefined : ("image" as const),
          accessibilityLabel: decorative ? undefined : "Norte",
          importantForAccessibility: decorative
            ? ("no-hide-descendants" as const)
            : ("yes" as const),
          accessibilityElementsHidden: decorative,
        };
  return (
    <Svg
      width={size}
      height={size / logoMark.aspectRatio}
      viewBox={logoMark.viewBox}
      color={variant === "mono" ? color : undefined}
      {...a11y}
    >
      {LAYERS.map((layer) => (
        <Path key={layer} fill={fillFor(layer)} d={logoMark.paths[layer]} />
      ))}
    </Svg>
  );
}
