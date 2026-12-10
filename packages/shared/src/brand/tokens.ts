/**
 * Canonical Norte brand tokens (ADR-024: the Sunset Coral palette, kept over the
 * blueprint's Volt Lime / Midnight Ink in ADR-020). Keep in sync with
 * docs/PRODUCT.md (Brand) and apps/web-admin/src/app/globals.css.
 * Apps import these; never hard-code brand hexes in UI.
 */
export const brandColors = {
  /** Signature 1 — headers, hero surfaces, tracking bars */
  electricBlue: "#3760F8",
  /** Signature 2 — primary buttons, accents, active states. Pair with graphiteNavy text (white on coral fails AA). */
  sunsetCoral: "#FF7A59",
  /** Dark surface — text on light, app surfaces, header blocks */
  graphiteNavy: "#12141F",
  /** Light surface */
  lavenderMist: "#DAD9FB",
  white: "#FFFFFF",
} as const;

/** Text color to use on top of each brand color. */
export const onBrandColor = {
  electricBlue: brandColors.white,
  sunsetCoral: brandColors.graphiteNavy,
  graphiteNavy: brandColors.white,
  lavenderMist: brandColors.graphiteNavy,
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
 * The page, wells and hairlines are tints of Lavender Mist, not plain greys,
 * so every light surface sits in the palette.
 */
export const lightColors = {
  /** Page background */
  background: "#F4F4FB",
  /** Cards and rows */
  card: "#FFFFFF",
  /** Hairlines and card borders */
  border: "#E4E3F4",
  /** Wells, inactive chips, input fills */
  muted: "#ECEBFA",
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

/** Functional colors — not brand; use for errors/warnings/success only. */
export const feedbackColors = {
  danger: "#DC2626",
  warning: "#F59E0B",
  success: "#16A34A",
} as const;

/** Figtree everywhere: ExtraBold (800) display; 400/500/600 for UI. */
export const brandTypography = {
  fontFamily: "Figtree",
  displayWeight: "800",
  displayLetterSpacingEm: -0.03,
  uiWeights: ["400", "500", "600"],
} as const;
