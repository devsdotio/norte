// Sentry's Expo config wraps Expo's default and adds debug ids so crash stack traces map to source (ADR-058).
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const path = require("path");

const projectRoot = __dirname;
const monorepoRoot = path.resolve(projectRoot, "../..");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getSentryExpoConfig(projectRoot);

config.watchFolders = [monorepoRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, "node_modules"),
  path.resolve(monorepoRoot, "node_modules"),
];

// Sentry's package always references Expo Router's old internal `build/global-state/router-store`, which Expo Router 58
// no longer ships (it reads it in a try/catch and falls back to null). Resolve it to an empty module so the bundler
// stops warning; screen tracing uses reactNavigationIntegration instead (src/lib/crash-reporting.ts).
const SENTRY_STALE_EXPO_ROUTER_STORE = "expo-router/build/global-state/router-store";
const resolveDefault = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === SENTRY_STALE_EXPO_ROUTER_STORE) return { type: "empty" };
  return resolveDefault
    ? resolveDefault(context, moduleName, platform)
    : context.resolveRequest(context, moduleName, platform);
};

module.exports = config;