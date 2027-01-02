import { ERRAND_PHOTO_MAX_EDGE_PX } from "@norte/shared";
import * as ImagePicker from "expo-image-picker";
import { useEffect, useRef } from "react";

import { PROTOTYPE_MODE } from "@/prototype/mode";

import { createEncryptedStorage, type KeyValueStore } from "./encrypted-storage";
import { preparePhotoForUpload } from "./photo-prep";

/**
 * Android may close Norte while the camera or gallery is on top (low memory). The app then starts again at Home and
 * what was typed is gone. So before the camera opens, the screen's draft is saved; on the next start the draft and
 * the photo Android kept (`getPendingResultAsync`) are handed back to the same screen.
 * The draft can hold an address, so it is only ever given an encrypted store. It is read once, then removed.
 */
type CapturedPhoto = { uri: string; mimeType: string };

export type Capture = {
  /** Which form this is; the same form asks for it back (`useInterruptedCapture`). */
  key: string;
  /** Where that form lives. */
  route: string;
  draft: unknown;
  /** Long edge the photo is shrunk to, when not the errand photo size. */
  maxEdge?: number;
};

export type InterruptedCapture = { key: string; draft: unknown; photo: CapturedPhoto | null };

/** Older than this, the form is no longer what the person was doing. */
export const CAPTURE_MAX_AGE_MS = 60 * 60_000;

const noteKey = (userId: string) => `norte.capture.${userId}`;

export function createCaptureRecovery(deps: {
  store: KeyValueStore;
  pendingResult: () => Promise<ImagePicker.ImagePickerResult | ImagePicker.ImagePickerErrorResult | null>;
  prepare: typeof preparePhotoForUpload;
  nowMs: () => number;
}) {
  let owner: string | null = null;
  let interrupted: InterruptedCapture | null = null;
  const listeners = new Set<() => void>();

  return {
    /** Runs `launch` (a camera or gallery call) with the draft saved until it returns. */
    async withCapture<T>(capture: Capture, launch: () => Promise<T>): Promise<T> {
      const userId = owner;
      if (!userId) return launch();
      // Best effort: a failed save only means a closed app loses the draft, as before.
      await deps.store.setItem(noteKey(userId), JSON.stringify({ ...capture, at: deps.nowMs() })).catch(() => undefined);
      try {
        return await launch();
      } finally {
        await deps.store.removeItem(noteKey(userId)).catch(() => undefined);
      }
    },

    /** At app start, once signed in and unlocked: the route to reopen, or null when nothing was interrupted. */
    async recover(userId: string): Promise<string | null> {
      owner = userId;
      try {
        const raw = await deps.store.getItem(noteKey(userId));
        if (!raw) return null;
        await deps.store.removeItem(noteKey(userId));
        const note = JSON.parse(raw) as Capture & { at: number };
        if (deps.nowMs() - note.at > CAPTURE_MAX_AGE_MS) return null;
        const result = await deps.pendingResult().catch(() => null);
        const asset = result && "assets" in result ? result.assets?.[0] : undefined;
        const photo = asset
          ? await deps.prepare(asset.uri, asset.width, asset.height, note.maxEdge ?? ERRAND_PHOTO_MAX_EDGE_PX).catch(() => null)
          : null;
        interrupted = { key: note.key, draft: note.draft, photo };
        for (const listener of [...listeners]) listener();
        return note.route;
      } catch {
        return null;
      }
    },

    /** The interrupted capture of this form, once. */
    take(key: string): InterruptedCapture | null {
      if (interrupted?.key !== key) return null;
      const found = interrupted;
      interrupted = null;
      return found;
    },

    onInterrupted(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** On sign-out: nothing of this account stays on the phone. */
    async clear(userId: string): Promise<void> {
      owner = null;
      interrupted = null;
      await deps.store.removeItem(noteKey(userId)).catch(() => undefined);
    },
  };
}

const recovery = createCaptureRecovery({
  store: createEncryptedStorage(),
  pendingResult: () => ImagePicker.getPendingResultAsync(),
  prepare: preparePhotoForUpload,
  nowMs: () => Date.now(),
});

export const withCapture: typeof recovery.withCapture = (capture, launch) =>
  PROTOTYPE_MODE ? launch() : recovery.withCapture(capture, launch);
export const recoverCapture = recovery.recover;
export const clearCapture = recovery.clear;

/** Hands this form its interrupted capture, once. Pass null while the form can't take it yet (still loading). */
export function useInterruptedCapture(key: string | null, onRecovered: (capture: InterruptedCapture) => void): void {
  const handler = useRef(onRecovered);
  useEffect(() => {
    handler.current = onRecovered;
  });
  useEffect(() => {
    if (!key) return;
    const check = () => {
      const found = recovery.take(key);
      if (found) handler.current(found);
    };
    check();
    return recovery.onInterrupted(check);
  }, [key]);
}
