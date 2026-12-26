/**
 * Norte design tokens — one UI language for every portal (customer + rider
 * mobile, web admin). Built on the brand palette in ./tokens.ts (ADR-024).
 *
 * Platform-neutral on purpose: numbers are px / ms, colours are hex, depth and
 * sheen are CSS strings that both React Native (New Architecture `boxShadow`,
 * `backgroundImage`) and the web understand.
 *
 *   apps/mobile/src/components/kit/theme.ts   reads these (+ Android lite depth)
 *   apps/web-admin/tailwind.config.ts         turns these into utilities
 *
 * Never hard-code a colour, radius, shadow, duration or easing in an app;
 * add a token here first.
 */
import { brandColors, graphiteColors, lightColors } from "./tokens";

/* ------------------------------------------------------------------ colour */

/**
 * Colour by role, for light surfaces. Pairs (`x` on `xSoft`, `onX` on `x`)
 * hold WCAG AA (4.5:1) — enforced in design-tokens.test.ts.
 *
 *   Graphite Navy  text, headers, primary buttons
 *   Sunset Coral   the one call to action per screen, progress, brand marks
 *   Electric Blue  selection and information (chips, radios, links, active nav)
 *   Lavender Mist  the surface behind a selection or a notice
 */
export const uiColor = {
  /* Text */
  ink: brandColors.graphiteNavy,
  inkMuted: lightColors.textMuted,
  /** Placeholder / tertiary. Below AA for body text — hints and icons only. */
  inkSubtle: lightColors.textSubtle,

  /* Surfaces (tints of Lavender Mist, never plain greys) */
  page: lightColors.background,
  card: lightColors.card,
  muted: lightColors.muted,
  line: lightColors.border,
  lavender: brandColors.lavenderMist,
  lavenderSoft: "#EFEEFD",

  /* Brand roles */
  primary: brandColors.graphiteNavy,
  onPrimary: brandColors.white,
  accent: brandColors.sunsetCoral,
  onAccent: brandColors.graphiteNavy,
  accentSoft: lightColors.coralSoft,
  /** Electric Blue — fills, rings, icons. */
  info: brandColors.electricBlue,
  onInfo: brandColors.white,
  /** Electric Blue darkened for text on `infoSoft`. */
  infoInk: "#2443C9",
  infoSoft: "#E9EDFE",

  /* Feedback (functional, not brand) */
  danger: lightColors.danger,
  onDanger: brandColors.white,
  dangerSoft: lightColors.dangerSoft,
  warning: "#A1450B",
  warningSoft: "#FEF3E2",
  success: "#08734A",
  successSoft: "#E4F6EC",

  /* Graphite surfaces */
  graphite: brandColors.graphiteNavy,
  graphiteRaised: graphiteColors.raised,
  graphiteLine: graphiteColors.border,
  onGraphite: graphiteColors.textSubtle,
  onGraphiteMuted: graphiteColors.textMuted,

  white: brandColors.white,
} as const;

export type UiColorRole = keyof typeof uiColor;

/**
 * Status tones shared by pills/badges on every portal. Each is a soft fill with
 * AA text, so a long table of statuses stays calm and readable.
 */
export const uiTone = {
  neutral: { bg: uiColor.muted, fg: uiColor.inkMuted },
  info: { bg: uiColor.infoSoft, fg: uiColor.infoInk },
  accent: { bg: uiColor.accentSoft, fg: uiColor.ink },
  success: { bg: uiColor.successSoft, fg: uiColor.success },
  warning: { bg: uiColor.warningSoft, fg: uiColor.warning },
  danger: { bg: uiColor.dangerSoft, fg: uiColor.danger },
} as const;

export type UiTone = keyof typeof uiTone;

/* ------------------------------------------------------------------ layout */

/** 4-pt spacing scale (px). */
export const uiSpace = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Generous, soft corners (px). xs = small controls, lg = cards, xl = headers and bars. */
export const uiRadius = {
  xs: 10,
  sm: 14,
  md: 18,
  lg: 24,
  xl: 32,
  pill: 999,
} as const;

/** Minimum touch / click target (iOS HIG 44 pt, WCAG 2.5.5). */
export const uiTouchTarget = 44;

/* -------------------------------------------------------------- typography */

/** Figtree type ramp (px). Weights are numeric; mobile maps them to font families. */
export const uiType = {
  display: { size: 30, lineHeight: 34, weight: 800, tracking: -0.8 },
  title: { size: 22, lineHeight: 28, weight: 700, tracking: -0.4 },
  section: { size: 18, lineHeight: 24, weight: 700, tracking: -0.2 },
  body: { size: 16, lineHeight: 22, weight: 500, tracking: 0 },
  label: { size: 15, lineHeight: 20, weight: 600, tracking: 0 },
  caption: { size: 13, lineHeight: 18, weight: 500, tracking: 0 },
  micro: { size: 11, lineHeight: 14, weight: 700, tracking: 0.6 },
} as const;

export type UiTypeRole = keyof typeof uiType;

/* ------------------------------------------------------------------ motion */

/**
 * Motion is quick and quiet: feedback within 100 ms, transitions ≤ 320 ms,
 * entrances ≤ 360 ms, travel ≤ 12 px, tilt ≤ 4°. Everything turns off when
 * the OS asks for reduced motion.
 */
export const uiMotion = {
  duration: {
    /** Press / hover feedback. */
    instant: 90,
    /** Colour, opacity, small state changes. */
    fast: 150,
    /** Toggles, menus, sheets opening. */
    base: 220,
    /** Larger layout moves, sheets closing. */
    slow: 320,
    /** Content entering the screen. */
    enter: 360,
  },
  /** Cubic-bezier control points. */
  easing: {
    /** Decelerate — things arriving. The house curve. */
    out: [0.16, 1, 0.3, 1],
    /** Accelerate — things leaving. */
    in: [0.4, 0, 1, 1],
    /** Symmetric — loops and moves between two resting states. */
    inOut: [0.65, 0, 0.35, 1],
    /** iOS-like glide: quick off the mark, long soft landing. Highlights and pages moving into place. */
    glide: [0.32, 0.72, 0, 1],
    /** Lands a touch past the mark and settles. Small things only (an icon). */
    spring: [0.34, 1.56, 0.64, 1],
  },
  /** ms between staggered items; only the first `staggerMax` items stagger. */
  stagger: 40,
  staggerMax: 6,
  /** px an entering item rises from. */
  enterDistance: 10,
  /** Press feedback: scale and max 3D tilt (deg). */
  press: { sink: 0.97, tilt: 3 },
  /** React Native Animated.spring presets (speed / bounciness). */
  spring: {
    press: { speed: 28, bounciness: 6 },
    select: { speed: 20, bounciness: 9 },
    settle: { speed: 14, bounciness: 4 },
  },
  /**
   * Launch splash ("B spring, gentle", docs/superpowers/specs/2026-12-09-splash-screen-design.md):
   * the logo outline draws with physical springs (stiffness / damping, mass 1) for Animated.spring.
   */
  splash: {
    /** ms between the three logo pieces starting to draw (top, middle, base). */
    stagger: 200,
    /** A piece fills once its draw spring is this fraction of the way to settling (≈ the outline has fully closed). */
    closeFraction: 0.85,
    /** Outline width at rest and at peak speed, in logo viewBox units. */
    strokeRest: 13,
    strokePeak: 27,
    /** Outline draw: a soft spring that traces each piece over ~0.9 s and lands without overshoot. */
    draw: { stiffness: 55, damping: 13, mass: 1 },
    /** The whole mark springs in from 90%. */
    mark: { stiffness: 140, damping: 15, mass: 1, from: 0.9 },
    /** After the animation, ms of holding before a spinner appears. */
    waitSpinnerAfter: 2500,
    /** Length of the splash on a smooth run, in ms: draw, fill, then the finished emblem holds. */
    totalMs: 2000,
    /** Once the last piece closes, the emblem keeps easing toward the viewer (to this scale) until the end. */
    drift: 1.03,
    /**
     * Hand-off: the splash zooms through and fades over the next screen (already drawn underneath). The curve
     * (cubic-bezier x1, y1, x2, y2) starts at the drift's speed, so the motion never stops, and speeds up at the end.
     */
    exit: { duration: 450, scaleTo: 1.2, curve: [0.44, 0.05, 0.9, 0.6] },
    /**
     * Hand-off into a screen with the logo in its header (sign-in): the emblem flies and shrinks into that logo
     * while the screen's sheet rises underneath. Eases in and out (cubic-bezier) so it leaves and lands softly.
     */
    flight: { duration: 620, curve: [0.6, 0.05, 0.25, 1] },
  },
  /** Live-dot / badge breathing period (ms). */
  pulse: 1800,
} as const;

/** CSS `cubic-bezier()` for a uiMotion easing. */
export function cssEasing(
  curve: readonly [number, number, number, number],
): string {
  return `cubic-bezier(${curve.join(", ")})`;
}

/* ------------------------------------------------------- depth (soft 3D) */

/*
 * Soft 3D is carried by the edges, not by shadows. Outer shadows stay faint
 * and diffuse (softened 2026-12-19); depth reads from the bevel. Every raised surface gets
 * a faint rim, a lit top lip and a shaded bottom lip (the bevel), a soft
 * inner shade along the lower curve, and a near-invisible ambient seat —
 * plus a top-to-bottom `uiSheen` on its fill.
 */
const INK = "18, 20, 31";
const CORAL = "255, 122, 89";
const CORAL_DEEP = "150, 45, 18";
const BLUE = "55, 96, 248";
const BLUE_DEEP = "20, 40, 150";
const RED_DEEP = "90, 12, 6";

const LIGHT_EDGE = [
  `inset 0 0 0 1px rgba(${INK}, 0.045)`,
  `inset 0 1.5px 0 rgba(255, 255, 255, 1)`,
  `inset 0 -1.5px 0 rgba(${INK}, 0.05)`,
  `inset 0 -10px 18px -12px rgba(${INK}, 0.09)`,
].join(", ");
const DARK_EDGE = [
  `inset 0 0 0 1px rgba(255, 255, 255, 0.05)`,
  `inset 0 1px 0 rgba(255, 255, 255, 0.1)`,
  `inset 0 -2px 0 rgba(0, 0, 0, 0.3)`,
  `inset 0 -14px 24px -16px rgba(0, 0, 0, 0.55)`,
].join(", ");
const CORAL_EDGE = [
  `inset 0 1px 0 rgba(255, 255, 255, 0.55)`,
  `inset 0 -2px 0 rgba(${CORAL_DEEP}, 0.24)`,
  `inset 0 -12px 18px -12px rgba(${CORAL_DEEP}, 0.24)`,
].join(", ");
const BLUE_EDGE = [
  `inset 0 1px 0 rgba(255, 255, 255, 0.4)`,
  `inset 0 -2px 0 rgba(${BLUE_DEEP}, 0.3)`,
  `inset 0 -12px 18px -12px rgba(${BLUE_DEEP}, 0.3)`,
].join(", ");
const DANGER_EDGE = [
  `inset 0 1px 0 rgba(255, 255, 255, 0.3)`,
  `inset 0 -2px 0 rgba(${RED_DEEP}, 0.3)`,
  `inset 0 -12px 18px -12px rgba(${RED_DEEP}, 0.3)`,
].join(", ");
const AMBIENT = `0 1px 1px rgba(${INK}, 0.02), 0 6px 16px -12px rgba(${INK}, 0.045)`;

export const uiDepth = {
  /** Resting card on the light page. */
  card: `${LIGHT_EDGE}, ${AMBIENT}`,
  /** Selected / hovered / lifted card. */
  lifted: `${LIGHT_EDGE}, 0 1px 2px rgba(${INK}, 0.025), 0 10px 22px -14px rgba(${INK}, 0.075)`,
  /** Floating bar, sidebar, popover. */
  float: `${LIGHT_EDGE}, 0 1px 2px rgba(${INK}, 0.03), 0 10px 24px -16px rgba(${INK}, 0.075)`,
  /** Graphite header block: lit lower lip and a domed lower edge. */
  header: [
    `inset 0 -1.5px 0 rgba(255, 255, 255, 0.14)`,
    `inset 0 -3px 0 rgba(0, 0, 0, 0.35)`,
    `inset 0 -30px 36px -28px rgba(255, 255, 255, 0.16)`,
    `0 8px 18px -14px rgba(${INK}, 0.14)`,
  ].join(", "),
  /**
   * Electric Blue header block (rider registration). Same dome as `header`,
   * but the lower lip is a blurred deep-blue falloff instead of a hard black
   * line, matching the other blue surfaces (BLUE_EDGE).
   */
  headerBlue: [
    `inset 0 -1.5px 0 rgba(255, 255, 255, 0.22)`,
    `inset 0 -6px 10px -6px rgba(${BLUE_DEEP}, 0.45)`,
    `inset 0 -30px 36px -28px rgba(255, 255, 255, 0.18)`,
    `0 12px 24px -16px rgba(${BLUE}, 0.24)`,
    `0 2px 6px -4px rgba(${INK}, 0.08)`,
  ].join(", "),
  /** Dark card. */
  darkCard: `${DARK_EDGE}, 0 6px 14px -12px rgba(${INK}, 0.09)`,
  /** Graphite button. */
  buttonPrimary: `${DARK_EDGE}, 0 4px 10px -8px rgba(${INK}, 0.14)`,
  /** Coral button. */
  buttonAccent: `${CORAL_EDGE}, 0 4px 12px -10px rgba(${CORAL}, 0.24)`,
  /** Outline / secondary button. */
  buttonOutline: `${LIGHT_EDGE}, 0 1px 1px rgba(${INK}, 0.03)`,
  /** Electric Blue fill: selected chips, active nav, checked boxes. */
  buttonBlue: `${BLUE_EDGE}, 0 4px 12px -10px rgba(${BLUE}, 0.26)`,
  /** Destructive fill. */
  buttonDanger: `${DANGER_EDGE}, 0 4px 10px -8px rgba(${RED_DEEP}, 0.2)`,
  /** Pressed: the bevel flips — sunk into the page. */
  pressed: `inset 0 2px 4px rgba(${INK}, 0.12), inset 0 0 0 1px rgba(${INK}, 0.05)`,
  /** Selected option card: lifted, with a blue rim. */
  selected: `${LIGHT_EDGE}, 0 0 0 1px rgba(${BLUE}, 0.12), 0 10px 22px -14px rgba(${BLUE}, 0.16)`,
  /** Coral badges / live dots. */
  coralGlow: `${CORAL_EDGE}, 0 4px 10px -8px rgba(${CORAL}, 0.2)`,
  /** Docked bottom tab bar. */
  tabBar: [
    `inset 0 1.5px 0 rgba(255, 255, 255, 1)`,
    `inset 0 0 0 1px rgba(${INK}, 0.045)`,
    `inset 0 10px 14px -12px rgba(${INK}, 0.06)`,
    `0 -1px 0 rgba(${INK}, 0.03)`,
    `0 -8px 20px -16px rgba(${INK}, 0.06)`,
  ].join(", "),
  /** Raised tile inside a graphite block. */
  tile: `${DARK_EDGE}, 0 4px 8px -6px rgba(0, 0, 0, 0.22)`,
  /** Small raised tile on light (icon wells, avatars, chips). */
  chip: `inset 0 0 0 1px rgba(${INK}, 0.04), inset 0 1.5px 0 rgba(255, 255, 255, 0.95), inset 0 -2px 5px rgba(${INK}, 0.07), 0 2px 5px -3px rgba(${INK}, 0.08)`,
  /** Recessed field on light: shaded top inner edge, lit bottom lip. */
  well: `inset 0 1.5px 3px rgba(${INK}, 0.08), inset 0 0 0 1px rgba(${INK}, 0.03), inset 0 -1px 0 rgba(255, 255, 255, 0.95)`,
  /** Recessed field on graphite. */
  wellDark: `inset 0 2px 5px rgba(0, 0, 0, 0.35), inset 0 -1px 0 rgba(255, 255, 255, 0.05)`,
  /**
   * A paper object resting on a coloured hero (sign-in illustrations): a
   * shaded lower lip and one soft, diffuse seat shadow.
   */
  object: `inset 0 -3px 0 rgba(${INK}, 0.05), 0 12px 22px -14px rgba(${INK}, 0.28)`,
  /** Keyboard focus ring (web) — outside the bevel, Electric Blue. */
  focus: `0 0 0 2px rgba(255, 255, 255, 1), 0 0 0 4px rgba(${BLUE}, 0.55)`,
  none: "none",
} as const;

export type UiDepth = keyof typeof uiDepth;

/** A faint top-to-bottom light falloff on a surface's fill, as if lit from above. */
export const uiSheen = {
  light: "linear-gradient(180deg, #FFFFFF 0%, #FAFAFE 55%, #F2F1FB 100%)",
  dark: "linear-gradient(180deg, rgba(255, 255, 255, 0.07) 0%, rgba(255, 255, 255, 0) 55%)",
  blue: "linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0) 60%)",
  lavender: "linear-gradient(180deg, #F7F6FF 0%, #EFEEFD 100%)",
  coral:
    "linear-gradient(180deg, rgba(255, 255, 255, 0.2) 0%, rgba(255, 255, 255, 0) 60%)",
  /** Destructive fill (danger buttons): the same top light as coral. */
  danger:
    "linear-gradient(180deg, rgba(255, 255, 255, 0.2) 0%, rgba(255, 255, 255, 0) 60%)",
} as const;

/* ----------------------------------------------------------------- helpers */

/** "#3760F8" → "55 96 248" (space-separated channels for CSS `rgb(var(--x) / a)`). */
export function toRgbChannels(hex: string): string {
  const h = hex.replace("#", "");
  const full = h.length === 3 ? h.replace(/./g, (c) => c + c) : h;
  if (!/^[0-9a-fA-F]{6}$/.test(full))
    throw new Error(`Not a hex colour: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)).join(" ");
}

/** WCAG 2.x contrast ratio between two hex colours. */
export function contrastRatio(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = toRgbChannels(hex)
      .split(" ")
      .map((v) => {
        const c = Number(v) / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
