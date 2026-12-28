import { Platform } from "react-native";

import {
  brandColors,
  graphiteColors,
  lightColors,
  uiColor,
  uiDepth,
  uiRadius,
  uiSheen,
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

/*
 * SIGN-IN SCREENS ONLY (auth-shell, ui.tsx, otp-field and the like): they keep the soft-3D look.
 * Depth — soft 3D carried by the edges, not by shadows. The recipes live in
 * @norte/shared (`uiDepth`, `uiSheen`) so web admin draws the same bevels.
 */
const fullDepth = uiDepth;

/** Split a box-shadow list on the commas between layers (not inside rgba()). */
function shadowLayers(value: string): string[] {
  const layers: string[] = [];
  let level = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "(") level++;
    else if (ch === ")") level--;
    else if (ch === "," && level === 0) {
      layers.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  layers.push(value.slice(start).trim());
  return layers.filter(Boolean);
}

/**
 * Android draws every blurred shadow layer with a blur effect, and dozens of
 * them on one screen cost frames while scrolling and when the keyboard
 * resizes the page. There the depth keeps its crisp edges (the rim and lit or
 * shaded lips, which carry the soft-3D look) and at most one soft outer
 * shadow, and drops the blurred inner shading.
 */
function liteShadow(value: string): string {
  if (value === "none") return value;
  const kept: string[] = [];
  let outerBlur: string | null = null;
  for (const layer of shadowLayers(value)) {
    const inset = layer.startsWith("inset");
    // "inset? x y blur spread color": the lengths come before the colour.
    const lengths = (layer.replace(/^inset\s+/, "").split(/\s+(?=rgba?\(|#)/)[0] ?? "").split(/\s+/);
    const blur = lengths[2] ? parseFloat(lengths[2]) : 0;
    if (blur === 0) kept.push(layer);
    else if (!inset) outerBlur = layer; // keep the last (widest) soft outer shadow
  }
  if (outerBlur) kept.push(outerBlur);
  return kept.length ? kept.join(", ") : "none";
}

type Depth = { [K in keyof typeof fullDepth]: string };

export const depth: Depth =
  Platform.OS === "android"
    ? (Object.fromEntries(
        Object.entries(fullDepth).map(([k, v]) => [k, liteShadow(v)]),
      ) as Depth)
    : fullDepth;

/**
 * Sheens: a faint top-to-bottom light falloff on a surface's fill, as if lit
 * from above. Use as `backgroundImage` next to the surface's backgroundColor.
 */
export const sheen = uiSheen;
