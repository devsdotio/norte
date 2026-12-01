import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          cobalt: "#1D4ED8",
          teal: "#14B8A6",
          mint: "#5EEAD4",
          navy: "#0F172A",
          charcoal: "#18181B",
        },
        service: {
          pabili: "#EF4444",
          padeliver: "#F59E0B",
        },
        surface: {
          DEFAULT: "#F4F6FA",
          card: "#FFFFFF",
          muted: "#E8ECF4",
        },
      },
      borderRadius: {
        "2xl": "1rem",
        "3xl": "1.25rem",
      },
      boxShadow: {
        card: "0 4px 24px -4px rgba(15, 23, 42, 0.08)",
        soft: "0 2px 12px -2px rgba(15, 23, 42, 0.06)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-sans)", "sans-serif"],
      },
    },
  },
  plugins: [],
};

export default config;