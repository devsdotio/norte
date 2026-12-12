import { router, type Href } from "expo-router";

export const RIDER_TABS = ["home", "jobs", "rider-messages", "rider-account"];

export function isRiderTab(route: string): boolean {
  const name = /^\/\(rider\)\/(?:\(tabs\)\/)?([^/?]+)/.exec(route)?.[1];
  return !!name && RIDER_TABS.includes(name);
}

/**
 * How to reach a rider tab from the screen at `segments`. From a screen on top of the tabs (Credit) it goes back to
 * them: navigating would push a second set of tabs, each with its own location watch and new-job alert.
 */
export function tabMove(segments: readonly string[]): "navigate" | "dismissTo" {
  return segments[0] === "(rider)" && segments[1] === "(tabs)" ? "navigate" : "dismissTo";
}

export function openRiderTab(route: string, segments: readonly string[]): void {
  router[tabMove(segments)](route as Href);
}
