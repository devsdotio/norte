import { PHASE1_BOGO, afterWrongPin, pinProblem } from "@norte/shared";
import * as Crypto from "expo-crypto";

import { secureStore, type KeyValueStore } from "./encrypted-storage";

/**
 * App lock data for one user on this phone (F1.12, ADR-042), in SecureStore: a salted SHA-256 of the
 * PIN (never the PIN), whether fingerprint/face is on, and the wrong-PIN count, which survives
 * restarts so killing the app doesn't reset it. Kept when the person signs out, for when they sign back in on this
 * phone; deleted after too many wrong PINs, "Forgot PIN?" and account deletion.
 */
export type LockRecord = {
  pinHash: string;
  salt: string;
  biometrics: boolean;
  failed: number;
};

export type PinCheck =
  { ok: true } | { ok: false; attemptsLeft: number; signOut: boolean };

const lockKey = (userId: string) => `norte.lock.${userId}`;
const offeredKey = (userId: string) => `norte.lockOffered.${userId}`;

export function createAppLockStore(deps: {
  secure: KeyValueStore;
  sha256Hex: (text: string) => Promise<string>;
  randomHex: (bytes: number) => string;
}) {
  const { secure, sha256Hex, randomHex } = deps;
  const hash = (salt: string, pin: string) => sha256Hex(`${salt}:${pin}`);

  async function getLock(userId: string): Promise<LockRecord | null> {
    const raw = await secure.getItem(lockKey(userId));
    if (!raw) return null;
    try {
      const rec = JSON.parse(raw) as Partial<LockRecord>;
      if (typeof rec.pinHash !== "string" || typeof rec.salt !== "string")
        return null;
      return {
        pinHash: rec.pinHash,
        salt: rec.salt,
        biometrics: rec.biometrics === true,
        failed: Number(rec.failed) || 0,
      };
    } catch {
      return null;
    }
  }

  const save = (userId: string, rec: LockRecord) =>
    secure.setItem(lockKey(userId), JSON.stringify(rec));

  return {
    getLock,

    async setPin(userId: string, pin: string): Promise<void> {
      const problem = pinProblem(pin);
      if (problem) throw new Error(problem);
      const salt = randomHex(16);
      const prev = await getLock(userId);
      await save(userId, {
        pinHash: await hash(salt, pin),
        salt,
        biometrics: prev?.biometrics ?? false,
        failed: 0,
      });
    },

    async checkPin(userId: string, pin: string): Promise<PinCheck> {
      const rec = await getLock(userId);
      if (!rec) return { ok: false, attemptsLeft: 0, signOut: true };
      // Out of tries, but the app was killed before the sign-out finished: no more guesses, sign out now.
      if (rec.failed >= PHASE1_BOGO.appLock.maxPinAttempts) return { ok: false, attemptsLeft: 0, signOut: true };
      // Count the try before comparing, so killing the app mid-check still counts it.
      const wrong = afterWrongPin(rec.failed);
      await save(userId, { ...rec, failed: wrong.failed });
      if ((await hash(rec.salt, pin)) === rec.pinHash) {
        await save(userId, { ...rec, failed: 0 });
        return { ok: true };
      }
      return {
        ok: false,
        attemptsLeft: wrong.attemptsLeft,
        signOut: wrong.signOut,
      };
    },

    async resetFailures(userId: string): Promise<void> {
      const rec = await getLock(userId);
      if (rec && rec.failed !== 0) await save(userId, { ...rec, failed: 0 });
    },

    /**
     * The lock after an SMS sign-in: the same PIN and fingerprint setting, with a fresh set of tries. A PIN that had
     * used up its tries (the app was killed before the sign-out erased it) is erased now.
     */
    async afterCodeSignIn(userId: string): Promise<LockRecord | null> {
      const rec = await getLock(userId);
      if (!rec || rec.failed === 0) return rec;
      if (rec.failed >= PHASE1_BOGO.appLock.maxPinAttempts) {
        await secure.removeItem(lockKey(userId));
        return null;
      }
      const fresh = { ...rec, failed: 0 };
      await save(userId, fresh);
      return fresh;
    },

    async setBiometrics(userId: string, on: boolean): Promise<void> {
      const rec = await getLock(userId);
      if (rec) await save(userId, { ...rec, biometrics: on });
    },

    async clearLock(userId: string): Promise<void> {
      await secure.removeItem(lockKey(userId));
      await secure.removeItem(offeredKey(userId));
    },

    async hasOffered(userId: string): Promise<boolean> {
      return (await secure.getItem(offeredKey(userId))) === "1";
    },

    async markOffered(userId: string): Promise<void> {
      await secure.setItem(offeredKey(userId), "1");
    },
  };
}

export type AppLockStore = ReturnType<typeof createAppLockStore>;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

export const appLockStore: AppLockStore = createAppLockStore({
  secure: secureStore,
  sha256Hex: (text) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text),
  randomHex: (n) => toHex(Crypto.getRandomBytes(n)),
});
