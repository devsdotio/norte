/**
 * Canonical Norte brand tokens — source: concept blueprint §8 (docs/PRODUCT.md → Brand, ADR-020).
 * Apps import these; never hard-code brand hexes in UI.
 */
export const brandColors = {
  /** Signature 1 — emblem base, headers, hero surfaces, tracking bars */
  electricBlue: "#3760F8",
  /** Signature 2 — primary buttons, speed accents, active states. Always pair with midnightInk text. */
  voltLime: "#D2FC5A",
  /** Dark surface — text on light, app icon background, dark-mode surfaces */
  midnightInk: "#17161C",
  /** Light surface — backgrounds, cards, dividers, wordmark on dark */
  lavenderMist: "#DAD9FB",
  white: "#FFFFFF",
} as const;

/** Text color to use on top of each brand color (contrast rule from the blueprint). */
export const onBrandColor = {
  electricBlue: brandColors.white,
  voltLime: brandColors.midnightInk,
  midnightInk: brandColors.white,
  lavenderMist: brandColors.midnightInk,
} as const;

/** Sub-service UI accents (blueprint §8.4). */
export const serviceColors = {
  pabili: brandColors.voltLime,
  padeliver: brandColors.electricBlue,
  sakay: brandColors.lavenderMist,
  barkada: brandColors.midnightInk,
} as const;

/** Functional colors — not brand; use for errors/warnings/success only. */
export const feedbackColors = {
  danger: "#DC2626",
  warning: "#F59E0B",
  success: "#16A34A",
} as const;

/** Figtree everywhere: ExtraBold (800) display with -0.03em tracking; 400/500/600 for UI. */
export const brandTypography = {
  fontFamily: "Figtree",
  displayWeight: "800",
  displayLetterSpacingEm: -0.03,
  uiWeights: ["400", "500", "600"],
} as const;
