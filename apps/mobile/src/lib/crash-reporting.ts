/**
 * Crash reporting (Sentry, ADR-058). Imported first from `index.js`, so crashes in the headless background location
 * task (F5.3) are caught too. Every report goes through `crash-scrub.ts`: no user, phone, email, location or token
 * leaves the phone, and there are no screenshots, view dumps or session replays.
 *
 * Off in prototype mode (nothing real to report). The DSN is a public client key, safe to commit (like
 * google-services.json); uploading source maps needs SENTRY_AUTH_TOKEN as an EAS secret, never in the repo.
 */
import * as Sentry from "@sentry/react-native";
import { isRunningInExpoGo } from "expo";
import * as Updates from "expo-updates";

import { PROTOTYPE_MODE } from "@/prototype/mode";

import { scrubBreadcrumb, scrubEvent } from "./crash-scrub";

/** Sentry project `norte-wv/norte-mobile`. */
export const SENTRY_DSN =
  "https://63451e0ab87cc195345298036afdb916@o4512659775946752.ingest.us.sentry.io/4512659792265216";

/** Share of screen loads and network calls traced for speed (decided 2026-12-25); every crash is always sent. */
export const TRACES_SAMPLE_RATE = 0.1;

const nativeBuild = !isRunningInExpoGo();

/**
 * Screen-change tracing. Expo Router's own Sentry add-on reads an internal Expo Router file this version doesn't ship
 * (`build/global-state/router-store`), which only warns and traces nothing; React Navigation's integration works on
 * Expo Router's container, registered from the root layout (`useNavigationContainerRef`).
 */
export const navigationIntegration = Sentry.reactNavigationIntegration({
  enableTimeToInitialDisplay: nativeBuild,
  useDispatchedActionData: true,
});

Sentry.init({
  dsn: SENTRY_DSN,
  enabled: !PROTOTYPE_MODE,
  // The EAS Update channel names the build (development / preview / production, ADR-057).
  environment: Updates.channel || (__DEV__ ? "development" : "production"),
  sendDefaultPii: false,
  attachScreenshot: false,
  attachViewHierarchy: false,
  tracesSampleRate: TRACES_SAMPLE_RATE,
  enableNativeFramesTracking: nativeBuild,
  integrations: [navigationIntegration],
  beforeSend: (event) => scrubEvent(event),
  beforeSendTransaction: (event) => scrubEvent(event),
  beforeBreadcrumb: (crumb) => scrubBreadcrumb(crumb),
});

export { Sentry };
