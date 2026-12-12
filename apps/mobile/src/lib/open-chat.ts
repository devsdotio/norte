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
