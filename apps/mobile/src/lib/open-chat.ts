/** The errand whose chat is on screen, so a push for it shows no banner (`showPushInForeground`). */
let openErrandId: string | null = null;

/** Marks a chat as on screen. Returns what to call when it leaves; a newer chat is never cleared by an older one. */
export function enterChat(errandId: string): () => void {
  openErrandId = errandId;
  return () => {
    if (openErrandId === errandId) openErrandId = null;
  };
}

export function openChatErrandId(): string | null {
  return openErrandId;
}

/** How to open a pushed route while a chat may be on screen: the same chat stays, another chat takes its place. */
export function chatRouteAction(route: string, openId: string | null): "stay" | "replace" | "push" {
  const chat = /^\/(?:job-)?chat\?errand=(.+)$/.exec(route);
  if (!chat || openId === null) return "push";
  return chat[1] === openId ? "stay" : "replace";
}
