const { defineConfig } = require("eslint/config");
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    ignores: [".expo/**", "dist/**", "android/**", "ios/**", "node_modules/**", "expo-env.d.ts"],
  },
  {
    // React Compiler-era rules (react-hooks v7). They flag long-standing patterns here
    // (Animated.Value in useRef().current, reset-state-in-effect, Date.now() in render).
    // Kept visible as warnings and counted in docs/team/LINT_BASELINE.md rather than
    // rewritten mid-pilot; rewriting them risks behaviour changes.
    rules: {
      "react-hooks/refs": "warn",
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/purity": "warn",
    },
  },
]);
