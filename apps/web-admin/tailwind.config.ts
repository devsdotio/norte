import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Values live in src/app/globals.css (CSS variables, RGB channels).
        brand: {
          blue: "rgb(var(--color-electric-blue) / <alpha-value>)",
          coral: "rgb(var(--color-sunset-coral) / <alpha-value>)",
          graphite: "rgb(var(--color-graphite-navy) / <alpha-value>)",
          lavender: "rgb(var(--color-lavender-mist) / <alpha-value>)",
        },
        service: {
          pabili: "rgb(var(--color-service-pabili) / <alpha-value>)",
          padeliver: "rgb(var(--color-service-padeliver) / <alpha-value>)",
        },
        surface: {
          DEFAULT: "rgb(var(--color-surface) / <alpha-value>)",
          card: "rgb(var(--color-surface-card) / <alpha-value>)",
          muted: "rgb(var(--color-surface-muted) / <alpha-value>)",
        },
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
      boxShadow: {
        card: "0 4px 24px -4px rgba(18, 20, 31, 0.08)",
        soft: "0 2px 12px -2px rgba(18, 20, 31, 0.06)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-sans)", "system-ui", "sans-serif"], // Figtree; headings use font-extrabold
      },
    },
  },
  plugins: [],
};

export default config;