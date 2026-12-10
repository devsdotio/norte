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

  it("two writes use different keys", async () => {
    const { secure, store } = setup();
    await store.setItem(KEY, SESSION);
    const first = [...secure.map.values()][0];
    await store.setItem(KEY, SESSION);
    const second = [...secure.map.values()][0];
    expect(first).not.toBe(second);
  });

  it("uses a SecureStore-safe key name", async () => {
    const { secure, store } = setup();
    await store.setItem("sb-x:auth/token", SESSION);
    expect([...secure.map.keys()][0]).toMatch(/^[A-Za-z0-9._-]+$/);
  });
});
