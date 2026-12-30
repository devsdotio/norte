import type { Config } from "tailwindcss";
import plugin from "tailwindcss/plugin";

// Relative import: the pnpm workspace link can break on Windows (see next.config.ts).
import { serviceColors } from "../../packages/shared/src/brand/tokens";
import {
  cssEasing,
  toRgbChannels,
  uiColor,
  uiMotion,
  uiRadius,
  uiType,
} from "../../packages/shared/src/brand/design-tokens";

/*
 * Every value here comes from @norte/shared design tokens (design-tokens.ts),
 * the same source the mobile kit reads. Colours are emitted once as CSS
 * variables (RGB channels) so opacity modifiers work: bg-info/10.
 */

const kebab = (s: string) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const cssVar = (name: string) => `rgb(var(--ui-${kebab(name)}) / <alpha-value>)`;

const colorVars: Record<string, string> = {};
for (const [name, hex] of Object.entries(uiColor)) colorVars[`--ui-${kebab(name)}`] = toRgbChannels(hex);
for (const [name, hex] of Object.entries(serviceColors)) colorVars[`--ui-service-${name}`] = toRgbChannels(hex);

const px = (n: number) => `${n}px`;
// Type sizes in rem so they follow the admin's root size (globals.css).
const rem = (n: number) => `${n / 16}rem`;
const ms = (n: number) => `${n}ms`;

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  // Stagger classes are often built from an index (`stagger-${i}`).
  safelist: Array.from({ length: uiMotion.staggerMax + 1 }, (_, i) => `stagger-${i}`),
  theme: {
    extend: {
      colors: {
        // Brand names (kept for existing classes).
        brand: {
          blue: cssVar("info"),
          coral: cssVar("accent"),
          graphite: cssVar("ink"),
          lavender: cssVar("lavender"),
        },
        // Roles.
        ink: {
          DEFAULT: cssVar("ink"),
          muted: cssVar("inkMuted"),
          subtle: cssVar("inkSubtle"),
        },
        surface: {
          DEFAULT: cssVar("page"),
          card: cssVar("card"),
          muted: cssVar("muted"),
          lavender: cssVar("lavenderSoft"),
        },
        line: cssVar("line"),
        // Edge of a text box: 3:1 on white, so an empty field is visible without shading.
        field: cssVar("inkSubtle"),
        primary: { DEFAULT: cssVar("primary"), fg: cssVar("onPrimary") },
        accent: { DEFAULT: cssVar("accent"), fg: cssVar("onAccent"), soft: cssVar("accentSoft") },
        info: { DEFAULT: cssVar("info"), fg: cssVar("onInfo"), ink: cssVar("infoInk"), soft: cssVar("infoSoft") },
        danger: { DEFAULT: cssVar("danger"), fg: cssVar("onDanger"), soft: cssVar("dangerSoft") },
        warning: { DEFAULT: cssVar("warning"), soft: cssVar("warningSoft") },
        success: { DEFAULT: cssVar("success"), soft: cssVar("successSoft") },
        graphite: {
          DEFAULT: cssVar("graphite"),
          raised: cssVar("graphiteRaised"),
          line: cssVar("graphiteLine"),
          fg: cssVar("onGraphite"),
          muted: cssVar("onGraphiteMuted"),
        },
        service: Object.fromEntries(
          Object.keys(serviceColors).map((name) => [name, `rgb(var(--ui-service-${name}) / <alpha-value>)`]),
        ),
      },
      // Tailwind's lg/xl/2xl/3xl land on the shared soft-corner scale.
      borderRadius: {
        lg: px(uiRadius.xs),
        xl: px(uiRadius.sm),
        "2xl": px(uiRadius.md),
        "3xl": px(uiRadius.lg),
        "4xl": px(uiRadius.xl),
      },
      // The admin is flat (ADR-061): one hairline edge, no bevels, sheens or drop shadows.
      // The soft-3D `uiDepth` / `uiSheen` tokens stay for the mobile app.
      boxShadow: {
        rim: "inset 0 0 0 1px rgb(var(--ui-line))",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-sans)", "system-ui", "sans-serif"],
      },
      fontSize: Object.fromEntries(
        Object.entries(uiType).map(([role, t]) => [
          role,
          [rem(t.size), { lineHeight: rem(t.lineHeight), fontWeight: String(t.weight), letterSpacing: rem(t.tracking) }],
        ]),
      ),
      transitionDuration: {
        DEFAULT: ms(uiMotion.duration.fast),
        ...Object.fromEntries(Object.entries(uiMotion.duration).map(([k, v]) => [k, ms(v)])),
      },
      transitionTimingFunction: {
        DEFAULT: cssEasing(uiMotion.easing.out),
        out: cssEasing(uiMotion.easing.out),
        in: cssEasing(uiMotion.easing.in),
        "in-out": cssEasing(uiMotion.easing.inOut),
        glide: cssEasing(uiMotion.easing.glide),
        spring: cssEasing(uiMotion.easing.spring),
      },
      keyframes: {
        "rise-in": {
          from: { opacity: "0", transform: `translateY(${uiMotion.enterDistance}px)` },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "fade-in": { from: { opacity: "0" }, to: { opacity: "1" } },
        // A page arriving. Ends on `none`: a leftover transform would trap fixed dialogs inside the page.
        "page-in": {
          from: { opacity: "0", transform: `translateY(${uiMotion.enterDistance}px)` },
          to: { opacity: "1", transform: "none" },
        },
        // Skeleton sweep: a light band crossing a placeholder.
        shimmer: { from: { transform: "translateX(-100%)" }, to: { transform: "translateX(100%)" } },
        // Dialogs and popovers arriving.
        "scale-in": {
          from: { opacity: "0", transform: "scale(0.97)" },
          to: { opacity: "1", transform: "scale(1)" },
        },
        // Detail sheets arriving from the right edge.
        "slide-in": { from: { transform: "translateX(100%)" }, to: { transform: "none" } },
        // Splash after sign-in (components/splash): the outline draws, fills, then the screen zooms through.
        "splash-draw": { from: { strokeDashoffset: "1" }, to: { strokeDashoffset: "0" } },
        "splash-fill": { from: { fillOpacity: "0" }, to: { fillOpacity: "1" } },
        "splash-mark": { from: { transform: `scale(${uiMotion.splash.mark.from})` }, to: { transform: "none" } },
        "splash-breathe": { "50%": { transform: `scale(${uiMotion.splash.drift})` } },
        "splash-zoom": { to: { transform: `scale(${uiMotion.splash.exit.scaleTo})` } },
        "splash-out": { to: { opacity: "0" } },
      },
      animation: {
        "rise-in": `rise-in ${ms(uiMotion.duration.enter)} ${cssEasing(uiMotion.easing.out)} both`,
        "fade-in": `fade-in ${ms(uiMotion.duration.base)} ${cssEasing(uiMotion.easing.out)} both`,
        "page-in": `page-in ${ms(uiMotion.duration.enter)} ${cssEasing(uiMotion.easing.glide)} backwards`,
        shimmer: `shimmer 1.4s ${cssEasing(uiMotion.easing.inOut)} infinite`,
        "slide-in": `slide-in ${ms(uiMotion.duration.slow)} ${cssEasing(uiMotion.easing.out)} both`,
        "scale-in": `scale-in ${ms(uiMotion.duration.base)} ${cssEasing(uiMotion.easing.out)} both`,
        "splash-draw": `splash-draw 800ms ${cssEasing(uiMotion.easing.inOut)} both, splash-fill 250ms ${cssEasing(uiMotion.easing.out)} both`,
        "splash-mark": `splash-mark 800ms ${cssEasing(uiMotion.easing.out)} both, splash-breathe ${ms(uiMotion.pulse)} ease-in-out 1300ms infinite`,
        "splash-zoom": `splash-zoom ${ms(uiMotion.splash.exit.duration)} ${cssEasing(uiMotion.splash.exit.curve)} both`,
        "splash-out": `splash-out ${ms(uiMotion.splash.exit.duration)} ${cssEasing(uiMotion.splash.exit.curve)} both`,
      },
      minHeight: { touch: "44px" },
      minWidth: { touch: "44px" },
    },
  },
  plugins: [
    plugin(({ addBase, addUtilities }) => {
      addBase({ ":root": colorVars });
      // .stagger-0 … .stagger-6: animation delay for list entrances.
      addUtilities(
        Object.fromEntries(
          Array.from({ length: uiMotion.staggerMax + 1 }, (_, i) => [
            `.stagger-${i}`,
            { animationDelay: ms(i * uiMotion.stagger) },
          ]),
        ),
      );
    }),
  ],
};

export default config;
