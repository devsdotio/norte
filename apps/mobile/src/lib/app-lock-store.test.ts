import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import { createAppLockStore } from "./app-lock-store";
import type { KeyValueStore } from "./encrypted-storage";

// vi.mock is hoisted above the imports.
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0 }));
vi.mock("expo-crypto", () => ({}));

function memory(): KeyValueStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

const deps = (secure: KeyValueStore) => ({
  secure,
  sha256Hex: async (t: string) => createHash("sha256").update(t).digest("hex"),
  randomHex: (n: number) => randomBytes(n).toString("hex"),
});

const U = "user-1";

describe("app lock store (F1.12)", () => {
  it("stores a hash, never the PIN", async () => {
    const secure = memory();
    await createAppLockStore(deps(secure)).setPin(U, "2580");
    const raw = [...secure.map.values()].join("|");
    expect(raw).not.toContain("2580");
    expect(await createAppLockStore(deps(secure)).getLock(U)).toMatchObject({ biometrics: false, failed: 0 });
  });

  it("same PIN, different salt, different hash", async () => {
    const secure = memory();
    const store = createAppLockStore(deps(secure));
    await store.setPin(U, "2580");
    const a = (await store.getLock(U))!;
    await store.setPin(U, "2580");
    const b = (await store.getLock(U))!;
    expect(a.salt).not.toBe(b.salt);
    expect(a.pinHash).not.toBe(b.pinHash);
  });

  it("refuses weak PINs", async () => {
    await expect(createAppLockStore(deps(memory())).setPin(U, "1234")).rejects.toThrow("weak");
  });

  it("correct PIN unlocks and resets the count", async () => {
    const store = createAppLockStore(deps(memory()));
    await store.setPin(U, "2580");
    expect(await store.checkPin(U, "0000")).toEqual({ ok: false, attemptsLeft: 4, signOut: false });
    expect(await store.checkPin(U, "2580")).toEqual({ ok: true });
    expect((await store.getLock(U))!.failed).toBe(0);
  });

  it("counts wrong PINs across store instances", async () => {
    const secure = memory();
    const first = createAppLockStore(deps(secure));
    await first.setPin(U, "2580");
    for (let i = 0; i < 4; i++) await first.checkPin(U, "0000");
    const second = createAppLockStore(deps(secure));
    expect(await second.checkPin(U, "0000")).toEqual({ ok: false, attemptsLeft: 0, signOut: true });
  });

  it("no more guesses after the last try, even with the right PIN (app killed mid sign-out)", async () => {
    const secure = memory();
    const store = createAppLockStore(deps(secure));
    await store.setPin(U, "2580");
    for (let i = 0; i < 5; i++) await store.checkPin(U, "0000");
    expect(await createAppLockStore(deps(secure)).checkPin(U, "2580")).toEqual({ ok: false, attemptsLeft: 0, signOut: true });
  });

  it("a biometric unlock resets the count", async () => {
    const store = createAppLockStore(deps(memory()));
    await store.setPin(U, "2580");
    await store.checkPin(U, "0000");
    await store.resetFailures(U);
    expect((await store.getLock(U))!.failed).toBe(0);
  });

  it("an SMS sign-in keeps the PIN and fingerprint setting, with a fresh set of tries", async () => {
    const store = createAppLockStore(deps(memory()));
    expect(await store.afterCodeSignIn(U)).toBeNull();
    await store.setPin(U, "2580");
    await store.setBiometrics(U, true);
    await store.checkPin(U, "0000");
    expect(await store.afterCodeSignIn(U)).toMatchObject({ biometrics: true, failed: 0 });
    expect(await store.checkPin(U, "2580")).toEqual({ ok: true });
  });

  it("an SMS sign-in erases a PIN that had used up its tries", async () => {
    const store = createAppLockStore(deps(memory()));
    await store.setPin(U, "2580");
    for (let i = 0; i < 5; i++) await store.checkPin(U, "0000");
    expect(await store.afterCodeSignIn(U)).toBeNull();
    expect(await store.getLock(U)).toBeNull();
  });

  it("clearLock removes the lock and the offered flag", async () => {
    const secure = memory();
    const store = createAppLockStore(deps(secure));
    await store.setPin(U, "2580");
    await store.markOffered(U);
    expect(await store.hasOffered(U)).toBe(true);
    await store.clearLock(U);
    expect(await store.getLock(U)).toBeNull();
    expect(await store.hasOffered(U)).toBe(false);
    expect(secure.map.size).toBe(0);
  });

  it("keeps locks per user", async () => {
    const store = createAppLockStore(deps(memory()));
    await store.setPin(U, "2580");
    expect(await store.getLock("user-2")).toBeNull();
  });

  it("biometrics flag survives a PIN change", async () => {
    const store = createAppLockStore(deps(memory()));
    await store.setPin(U, "2580");
    await store.setBiometrics(U, true);
    await store.setPin(U, "1357");
    expect((await store.getLock(U))!.biometrics).toBe(true);
  });

  it("a SecureStore error is not 'no lock'", async () => {
    const secure: KeyValueStore = {
      getItem: async () => {
        throw new Error("keystore busy");
      },
      setItem: async () => undefined,
      removeItem: async () => undefined,
    };
    await expect(createAppLockStore(deps(secure)).getLock(U)).rejects.toThrow("keystore busy");
  });

  it("a damaged record counts as no lock", async () => {
    const secure = memory();
    secure.map.set(`norte.lock.${U}`, "{not json");
    expect(await createAppLockStore(deps(secure)).getLock(U)).toBeNull();
  });
});
