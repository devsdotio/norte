/**
 * Canonical brand colors — keep in sync with docs/PRODUCT.md (Brand) and
 * apps/web-admin/src/app/globals.css.
 */
export const brandColors = {
  /** Signature 1 */
  electricBlue: "#3760F8",
  /** Signature 2 — pair with graphiteNavy text (white on coral fails AA). */
  sunsetCoral: "#FF7A59",
  /** Dark surface */
  graphiteNavy: "#12141F",
  /** Light surface */
  lavenderMist: "#DAD9FB",
  white: "#FFFFFF",
} as const;

/**
 * Neutrals for content on the Graphite Navy surface (mobile).
 * Derived from the palette; use these instead of hand-written greys.
 */
export const graphiteColors = {
  /** Raised surface: inputs, cards on graphite */
  raised: "#1C1F2E",
  /** Hairline borders on graphite */
  border: "#2D3145",
  /** Body text on graphite */
  textSubtle: "#C8CBDD",
  /** Placeholder / helper text on graphite */
  textMuted: "#8F94AE",
  /** Error text on graphite */
  danger: "#FCA5A5",
} as const;

/**
 * Neutrals for the light app surfaces (customer and rider home screens):
 * light page, white cards, Graphite Navy header blocks and primary buttons.
 */
export const lightColors = {
  /** Page background */
  background: "#F3F3F7",
  /** Cards and rows */
  card: "#FFFFFF",
  /** Hairlines and card borders */
  border: "#E7E7EE",
  /** Wells, inactive chips, input fills */
  muted: "#EEEEF4",
  /** Secondary text on light */
  textMuted: "#5F6377",
  /** Placeholder / tertiary text on light */
  textSubtle: "#858A9E",
  /** Soft coral tint behind coral icons */
  coralSoft: "#FFEAE3",
  /** Error text on light */
  danger: "#B42318",
  /** Error background on light */
  dangerSoft: "#FEECEB",
} as const;

export const serviceColors = {
  pabili: "#EF4444",
  padeliver: "#F59E0B",
  sakay: "#10B981",
  barkada: "#2563EB",
} as const;
