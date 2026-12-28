import AsyncStorage from "@react-native-async-storage/async-storage";
import { isStoreCategory } from "@norte/shared";

import type { DirectoryStore } from "./stores";

/*
 * F2.7 — the last store directory this phone loaded, so the store step and Home show it at once and still work on a
 * weak signal. The server stays the record: a fresh load always replaces it, and a copy older than a week is ignored.
 * Per user (a second account on the phone never sees it) and removed on sign-out, like recent orders. Storage
 * failures are ignored: the copy is a shortcut, never needed to order.
 */

export type StoreDirectoryCache = {
  savedAt: string;
  stores: DirectoryStore[];
  usualIds: string[];
  popularIds: string[];
};

export const STORE_CACHE_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const key = (userId: string) => `norte.storeDirectory.${userId}`;

function isStore(value: unknown): value is DirectoryStore {
  const s = value as DirectoryStore | null;
  return (
    !!s &&
    typeof s.id === "string" &&
    typeof s.name === "string" &&
    isStoreCategory(s.category) &&
    typeof s.location?.lat === "number" &&
    typeof s.location?.lng === "number" &&
    (s.status === "listed" || s.status === "pending")
  );
}

const ids = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];

/** A saved copy, or null when there is none, it can't be read, or it is older than a week. */
export function parseStoreCache(raw: string | null, now: Date = new Date()): StoreDirectoryCache | null {
  if (!raw) return null;
  let data: Partial<StoreDirectoryCache>;
  try {
    data = JSON.parse(raw) as Partial<StoreDirectoryCache>;
  } catch {
    return null;
  }
  const savedAt = typeof data.savedAt === "string" ? Date.parse(data.savedAt) : Number.NaN;
  if (!Number.isFinite(savedAt) || now.getTime() - savedAt > STORE_CACHE_MAX_AGE_MS || savedAt > now.getTime() + 60_000) {
    return null;
  }
  if (!Array.isArray(data.stores)) return null;
  return {
    savedAt: data.savedAt as string,
    stores: data.stores.filter(isStore),
    usualIds: ids(data.usualIds),
    popularIds: ids(data.popularIds),
  };
}

export async function loadStoreCache(userId: string): Promise<StoreDirectoryCache | null> {
  try {
    return parseStoreCache(await AsyncStorage.getItem(key(userId)));
  } catch {
    return null;
  }
}

export async function saveStoreCache(userId: string, cache: Omit<StoreDirectoryCache, "savedAt">): Promise<void> {
  try {
    await AsyncStorage.setItem(key(userId), JSON.stringify({ ...cache, savedAt: new Date().toISOString() }));
  } catch {
    // Not saved: the next load tries again.
  }
}

export async function clearStoreCache(userId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(key(userId));
  } catch {
    // Nothing to do: the copy is keyed by user, so another account still can't read it.
  }
}
