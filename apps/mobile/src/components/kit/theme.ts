import { brandColors, graphiteColors, lightColors } from "@norte/shared";

/**
 * Theme for the light app screens (customer + rider). Colours come from the
 * shared brand tokens; spacing sits on a 4-pt base.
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
} as const;

export const space = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 12,
  md: 16,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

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

export const type = {
  display: { fontSize: 30, lineHeight: 34, fontFamily: font.extrabold, letterSpacing: -0.8 },
  title: { fontSize: 22, lineHeight: 28, fontFamily: font.bold, letterSpacing: -0.4 },
  section: { fontSize: 18, lineHeight: 24, fontFamily: font.bold, letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22, fontFamily: font.medium },
  label: { fontSize: 15, lineHeight: 20, fontFamily: font.semibold },
  caption: { fontSize: 13, lineHeight: 18, fontFamily: font.medium },
  micro: { fontSize: 11, lineHeight: 14, fontFamily: font.bold, letterSpacing: 0.6 },
} as const;

/** Minimum touch target (iOS HIG 44pt). */
export const TOUCH = 44;

/*
 * Depth. Layered box shadows (contact + soft + ambient) give surfaces a
 * subtle 3D lift; inset highlights bevel buttons and dark cards.
 * Graphite Navy = rgb(18 20 31), Sunset Coral = rgb(255 122 89).
 */
const INK = "18, 20, 31";
const CORAL = "255, 122, 89";

export const depth = {
  /** Resting card on the light page. */
  card: `0 1px 2px rgba(${INK}, 0.05), 0 6px 16px -4px rgba(${INK}, 0.08), 0 18px 36px -18px rgba(${INK}, 0.18)`,
  /** Selected / lifted card. */
  lifted: `0 2px 4px rgba(${INK}, 0.06), 0 14px 28px -8px rgba(${INK}, 0.2), 0 30px 50px -24px rgba(${INK}, 0.32)`,
  /** Floating bottom bar. */
  float: `0 2px 6px rgba(${INK}, 0.2), 0 16px 36px -8px rgba(${INK}, 0.5)`,
  /** Graphite header block casting onto the page. */
  header: `0 18px 40px -22px rgba(${INK}, 0.6)`,
  /** Dark card: top edge highlight + drop. */
  darkCard: `inset 0 1px 0 rgba(255, 255, 255, 0.08), 0 16px 34px -16px rgba(${INK}, 0.55)`,
  /** Bevelled graphite button. */
  buttonPrimary: `inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 -3px 0 rgba(0, 0, 0, 0.35), 0 8px 18px -8px rgba(${INK}, 0.55)`,
  /** Bevelled coral button with a warm glow. */
  buttonAccent: `inset 0 1px 0 rgba(255, 255, 255, 0.4), inset 0 -3px 0 rgba(150, 45, 18, 0.28), 0 10px 22px -8px rgba(${CORAL}, 0.7)`,
  /** Outline button. */
  buttonOutline: `inset 0 -2px 0 rgba(${INK}, 0.06), 0 1px 2px rgba(${INK}, 0.06)`,
  /** Coral glow under badges / live dots. */
  coralGlow: `0 6px 16px -4px rgba(${CORAL}, 0.65)`,
  /** Bottom tab bar: hairline top edge plus an upward soft shadow. */
  tabBar: `0 -1px 0 ${lightColors.border}, 0 -10px 30px -12px rgba(${INK}, 0.18)`,
  /** Raised tile inside the graphite header. */
  tile: `inset 0 1px 0 rgba(255, 255, 255, 0.07), 0 6px 14px -8px rgba(0, 0, 0, 0.6)`,
  none: "none",
} as const;

/** @deprecated use `depth`; kept so older call sites keep a soft shadow. */
export const shadow = {
  card: { boxShadow: depth.card },
  float: { boxShadow: depth.float },
} as const;
