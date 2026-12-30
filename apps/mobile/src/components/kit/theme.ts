import {
  brandColors,
  graphiteColors,
  lightColors,
  uiColor,
  uiRadius,
  uiSpace,
  uiTouchTarget,
  uiType,
} from "@norte/shared";

/**
 * Theme for the light app screens (customer + rider). Colours come from the
 * shared brand tokens; spacing sits on a 4-pt base.
 *
 * Colour roles (ADR-024):
 *   Graphite Navy  text; rider headers and primary buttons
 *   Sunset Coral   the one call to action, progress, brand marks
 *   Electric Blue  selection and information (chosen chips, options, radios,
 *                  checkboxes, info icons, links); every customer header,
 *                  store banner and the errand tracker; rider registration
 *   Lavender Mist  the surface behind a selection or a notice
 */
export const color = {
  ...lightColors,
  text: brandColors.graphiteNavy,
  white: brandColors.white,
  coral: brandColors.sunsetCoral,
  blue: brandColors.electricBlue,
  graphite: brandColors.graphiteNavy,
  graphiteRaised: graphiteColors.raised,
  graphiteBorder: graphiteColors.border,
  onGraphite: graphiteColors.textSubtle,
  onGraphiteMuted: graphiteColors.textMuted,
  /** Lavender Mist, the brand's light surface. */
  lavender: brandColors.lavenderMist,
  /** A light Lavender Mist tint for calm, informational surfaces. */
  lavenderSoft: uiColor.lavenderSoft,
  /** Electric Blue text on `infoSoft`. */
  infoInk: uiColor.infoInk,
  infoSoft: uiColor.infoSoft,
  warning: uiColor.warning,
  warningSoft: uiColor.warningSoft,
  success: uiColor.success,
  successSoft: uiColor.successSoft,
  /** Dim layer behind a dialog or sheet (Graphite Navy at 50%). */
  scrim: "rgba(18, 20, 31, 0.5)",
} as const;

export const space = uiSpace;

/** Generous, soft corners; xl is for header and tab bar edges. */
export const radius = uiRadius;

/**
 * Figtree, the brand typeface, loaded in app/_layout.tsx. Each weight is its
 * own family: set `fontFamily` from here and never `fontWeight` (Android
 * ignores or fakes weights on custom fonts).
 */
export const font = {
  regular: "Figtree_400Regular",
  medium: "Figtree_500Medium",
  semibold: "Figtree_600SemiBold",
  bold: "Figtree_700Bold",
  extrabold: "Figtree_800ExtraBold",
} as const;

const FAMILY_BY_WEIGHT = {
  400: font.regular,
  500: font.medium,
  600: font.semibold,
  700: font.bold,
  800: font.extrabold,
} as const;

function ramp<K extends keyof typeof uiType>(role: K) {
  const t = uiType[role];
  return {
    fontSize: t.size,
    lineHeight: t.lineHeight,
    fontFamily: FAMILY_BY_WEIGHT[t.weight],
    ...(t.tracking ? { letterSpacing: t.tracking } : {}),
  };
}

/** The shared Figtree ramp (`uiType`) as React Native text styles. */
export const type = {
  display: ramp("display"),
  title: ramp("title"),
  section: ramp("section"),
  body: ramp("body"),
  label: ramp("label"),
  caption: ramp("caption"),
  micro: ramp("micro"),
} as const;

/** A theme colour (hex) at `alpha`, for scrims and gradients over maps: `withAlpha(color.blue, 0.8)`. */
export function withAlpha(hex: string, alpha: number): string {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** Minimum touch target (iOS HIG 44pt). */
export const TOUCH = uiTouchTarget;

/**
 * The one edge of a white surface (card, floating pill, tab bar). The app is flat (ADR-065): solid fills, no bevel,
 * sheen or shadow. Inset, so it never changes a layout. Surfaces with a colour or a border of their own need none.
 */
export const edge = `inset 0 0 0 1px ${color.border}`;
