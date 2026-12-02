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

/** Generous, soft corners (soft 3D look); xl is for header and tab bar edges. */
export const radius = {
  sm: 14,
  md: 18,
  lg: 24,
  xl: 32,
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
 * Depth — soft 3D. Surfaces read as gently domed rather than sharply lifted:
 *   - a wide, faint outer shadow (no hard contact line),
 *   - a light inner highlight on the top edge,
 *   - a soft inner shade along the bottom edge.
 * Graphite Navy = rgb(18 20 31), Sunset Coral = rgb(255 122 89).
 */
const INK = "18, 20, 31";
const CORAL = "255, 122, 89";

/** Inner rim shared by light surfaces: top catches light, bottom curves away. */
const LIGHT_RIM = `inset 0 1px 1px rgba(255, 255, 255, 0.95), inset 0 -3px 8px rgba(${INK}, 0.035)`;
/** Inner rim for Graphite surfaces. */
const DARK_RIM = `inset 0 1px 0 rgba(255, 255, 255, 0.07), inset 0 -10px 22px -12px rgba(0, 0, 0, 0.45)`;

export const depth = {
  /** Resting card on the light page. */
  card: `${LIGHT_RIM}, 0 2px 6px -2px rgba(${INK}, 0.04), 0 14px 32px -16px rgba(${INK}, 0.12)`,
  /** Selected / lifted card. */
  lifted: `${LIGHT_RIM}, 0 4px 10px -4px rgba(${INK}, 0.06), 0 22px 44px -20px rgba(${INK}, 0.2)`,
  /** Floating bottom bar. */
  float: `${LIGHT_RIM}, 0 4px 12px -4px rgba(${INK}, 0.08), 0 18px 40px -16px rgba(${INK}, 0.24)`,
  /** Graphite header block: domed lower edge, soft cast onto the page. */
  header: `inset 0 -1px 0 rgba(255, 255, 255, 0.06), inset 0 -18px 30px -22px rgba(255, 255, 255, 0.1), 0 16px 36px -22px rgba(${INK}, 0.35)`,
  /** Dark card. */
  darkCard: `${DARK_RIM}, 0 14px 30px -18px rgba(${INK}, 0.35)`,
  /** Soft graphite button. */
  buttonPrimary: `inset 0 1px 0 rgba(255, 255, 255, 0.12), inset 0 -3px 8px rgba(0, 0, 0, 0.28), 0 10px 20px -12px rgba(${INK}, 0.4)`,
  /** Soft coral button with a warm glow. */
  buttonAccent: `inset 0 1px 1px rgba(255, 255, 255, 0.45), inset 0 -4px 10px rgba(150, 45, 18, 0.16), 0 12px 24px -14px rgba(${CORAL}, 0.55)`,
  /** Outline button. */
  buttonOutline: `${LIGHT_RIM}, 0 2px 6px -3px rgba(${INK}, 0.08)`,
  /** Coral glow under badges / live dots. */
  coralGlow: `inset 0 1px 1px rgba(255, 255, 255, 0.4), 0 8px 18px -10px rgba(${CORAL}, 0.5)`,
  /** Bottom tab bar: no hard top line, a soft upward shade and a lit top rim. */
  tabBar: `inset 0 1px 1px rgba(255, 255, 255, 1), 0 -2px 8px -4px rgba(${INK}, 0.05), 0 -14px 34px -18px rgba(${INK}, 0.16)`,
  /** Raised tile inside the graphite header. */
  tile: `${DARK_RIM}, 0 8px 16px -12px rgba(0, 0, 0, 0.45)`,
  none: "none",
} as const;

/** @deprecated use `depth`; kept so older call sites keep a soft shadow. */
export const shadow = {
  card: { boxShadow: depth.card },
  float: { boxShadow: depth.float },
} as const;
