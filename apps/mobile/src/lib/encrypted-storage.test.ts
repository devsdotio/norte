import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { EncryptedStorage, type KeyValueStore } from "./encrypted-storage";

// vi.mock is hoisted above the imports.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0 }));

function memory(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

function setup() {
  const plain = memory();
  const secure = memory();
  const store = new EncryptedStorage({ plain, secure, randomBytes: (n) => new Uint8Array(randomBytes(n)) });
  return { plain, secure, store };
}

const KEY = "sb-abc-auth-token";
const SESSION = JSON.stringify({ access_token: "a.b.c", refresh_token: "r", user: { phone: "639171234567" } });

describe("EncryptedStorage (F1.12)", () => {
  it("round-trips a session", async () => {
    const { plain, store } = setup();
    await store.setItem(KEY, SESSION);
    expect(await store.getItem(KEY)).toBe(SESSION);
    const raw = plain.map.get(KEY)!;
    expect(raw.startsWith("enc1:")).toBe(true);
    expect(raw).not.toContain("access_token");
  });

  it("keeps an existing plain session and re-saves it encrypted", async () => {
    const { plain, secure, store } = setup();
    plain.map.set(KEY, '{"access_token":"a"}');
    expect(await store.getItem(KEY)).toBe('{"access_token":"a"}');
    expect(plain.map.get(KEY)!.startsWith("enc1:")).toBe(true);
    expect(secure.map.size).toBe(1);
    expect(await store.getItem(KEY)).toBe('{"access_token":"a"}');
  });

  it("a missing key means signed out", async () => {
    const { plain, secure, store } = setup();
    await store.setItem(KEY, SESSION);
    secure.map.clear();
    expect(await store.getItem(KEY)).toBeNull();
    expect(plain.map.has(KEY)).toBe(false);
  });

  it("garbage ciphertext means signed out", async () => {
    const { plain, store } = setup();
    plain.map.set(KEY, "enc1:zz");
    await expect(store.getItem(KEY)).resolves.toBeNull();
    expect(plain.map.has(KEY)).toBe(false);
  });

  it("removeItem clears both halves", async () => {
    const { plain, secure, store } = setup();
    await store.setItem(KEY, SESSION);
    await store.removeItem(KEY);
    expect(plain.map.size).toBe(0);
    expect(secure.map.size).toBe(0);
  });

  it("keeps one key per item, with a fresh IV each write", async () => {
    const { plain, secure, store } = setup();
    await store.setItem(KEY, SESSION);
    const key1 = [...secure.map.values()][0];
    const raw1 = plain.map.get(KEY);
    await store.setItem(KEY, SESSION);
    expect([...secure.map.values()][0]).toBe(key1);
    expect(plain.map.get(KEY)).not.toBe(raw1);
    expect(await store.getItem(KEY)).toBe(SESSION);
  });

  it("a read racing a token refresh never loses the session", async () => {
    // SecureStore answers slowly, so the read and the write overlap (auth-js doesn't serialise them).
    const plain = memory();
    const fast = memory();
    const secure: KeyValueStore = {
      getItem: async (k) => {
        await new Promise((r) => setTimeout(r, 5));
        return fast.getItem(k);
      },
      setItem: async (k, v) => {
        await new Promise((r) => setTimeout(r, 1));
        return fast.setItem(k, v);
      },
      removeItem: (k) => fast.removeItem(k),
    };
    const store = new EncryptedStorage({ plain, secure, randomBytes: (n) => new Uint8Array(randomBytes(n)) });
    await store.setItem(KEY, SESSION);
    const refreshed = SESSION.replace('"r"', '"r2"');
    const [read] = await Promise.all([store.getItem(KEY), store.setItem(KEY, refreshed)]);
    expect([SESSION, refreshed]).toContain(read);
    expect(await store.getItem(KEY)).toBe(refreshed);
  });

  it("a SecureStore error is not treated as a broken session", async () => {
    const plain = memory();
    const good = memory();
    let failing = false;
    const secure: KeyValueStore = {
      getItem: async (k) => {
        if (failing) throw new Error("keystore busy");
        return good.getItem(k);
      },
      setItem: (k, v) => good.setItem(k, v),
      removeItem: (k) => good.removeItem(k),
    };
    const store = new EncryptedStorage({ plain, secure, randomBytes: (n) => new Uint8Array(randomBytes(n)) });
    await store.setItem(KEY, SESSION);
    failing = true;
    await expect(store.getItem(KEY)).rejects.toThrow("keystore busy");
    failing = false;
    expect(await store.getItem(KEY)).toBe(SESSION);
  });

  it("keeps a plain session even when re-saving it fails", async () => {
    const plain = memory();
    const secure: KeyValueStore = {
      getItem: async () => null,
      setItem: async () => {
        throw new Error("keystore busy");
      },
      removeItem: async () => undefined,
    };
    plain.map.set(KEY, '{"access_token":"a"}');
    const store = new EncryptedStorage({ plain, secure, randomBytes: (n) => new Uint8Array(randomBytes(n)) });
    expect(await store.getItem(KEY)).toBe('{"access_token":"a"}');
    expect(plain.map.get(KEY)).toBe('{"access_token":"a"}');
  });

  it("uses a SecureStore-safe key name", async () => {
    const { secure, store } = setup();
    await store.setItem("sb-x:auth/token", SESSION);
    expect([...secure.map.keys()][0]).toMatch(/^[A-Za-z0-9._-]+$/);
  });
});
