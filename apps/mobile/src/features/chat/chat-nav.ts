import type { AppSide } from "@norte/shared";
import { router, type Href } from "expo-router";

/** Opens an errand's chat. Each side has its own screen: two on one URL would open the wrong side. */
export function openChat(side: AppSide, errandId: string): void {
  router.push(`${side === "rider" ? "/job-chat" : "/chat"}?errand=${errandId}` as Href);
}
