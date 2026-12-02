import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Brand palette — blueprint §8.3; source of truth: packages/shared/src/brand/tokens.ts
        brand: {
          blue: "#3760F8", // Electric Blue
          lime: "#D2FC5A", // Volt Lime — always with text-brand-ink
          ink: "#17161C", // Midnight Ink
          lavender: "#DAD9FB", // Lavender Mist
        },
        service: {
          pabili: "#D2FC5A",
          padeliver: "#3760F8",
          sakay: "#DAD9FB",
          barkada: "#17161C",
        },
        // Functional (not brand): errors, destructive actions, alert badges
        danger: "#DC2626",
        surface: {
          DEFAULT: "#F5F5FD", // light tint of Lavender Mist
          card: "#FFFFFF",
          muted: "#DAD9FB", // Lavender Mist — dividers, borders
        },
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
      boxShadow: {
        card: "0 4px 24px -4px rgba(23, 22, 28, 0.08)",
        soft: "0 2px 12px -2px rgba(23, 22, 28, 0.06)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-sans)", "system-ui", "sans-serif"], // Figtree; use font-extrabold tracking-[-0.03em] for headings
      },
    },
  },
  plugins: [],
};

export default config;