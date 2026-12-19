import { router, type Href } from "expo-router";

/**
 * Back, or the screen's logical parent when there is no history to go back to: a screen opened by a reload on web, a
 * link or a push has nothing behind it, and a bare `router.back()` then does nothing ("GO_BACK was not handled").
 */
export function goBack(fallback: Href): void {
  if (router.canGoBack()) router.back();
  else router.replace(fallback);
}
