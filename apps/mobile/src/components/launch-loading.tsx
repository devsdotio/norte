import { SplashFinalFrame } from "./splash/SplashFinalFrame";

/**
 * Full-screen wait while the session and profile load: the splash's finished frame with a coral spinner.
 * The animated splash plays once per cold start (app/index.tsx); every later wait shows this still frame.
 */
export function LaunchLoading() {
  return <SplashFinalFrame showSpinner />;
}
