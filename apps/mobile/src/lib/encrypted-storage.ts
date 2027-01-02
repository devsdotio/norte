import AsyncStorage from "@react-native-async-storage/async-storage";
import aesjs from "aes-js";
import * as SecureStore from "expo-secure-store";

/**
 * Encrypted storage for the Supabase session (F1.12, ADR-042), after Supabase's documented
 * LargeSecureStore for Expo: the session is too big for SecureStore alone, so an AES-256 key lives in
 * SecureStore and only the ciphertext goes in AsyncStorage.
 * - One key per item, made once; each write uses a fresh random IV. A write never swaps the key, so a
 *   crash between the two stores can't leave ciphertext without its key.
 * - Operations on the same item run one at a time: auth-js reads the session while auto-refresh writes
 *   it, and an interleaved read must never see a broken value and delete it.
 * - Only a definitely broken value (key gone, or it doesn't decrypt) is deleted and counts as signed
 *   out. A SecureStore error is passed on and nothing is deleted.
 * - A session saved before this shipped (plain JSON) is kept and re-saved encrypted, so updating the
 *   app signs nobody out.
 */
export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const PREFIX = "enc1:";
const IV_HEX = 32;

/** SecureStore keys may only hold letters, digits, ".", "-" and "_". */
const secureKey = (key: string) =>
  `norte.sk.${key.replace(/[^A-Za-z0-9._-]/g, "_")}`;

export class EncryptedStorage implements KeyValueStore {
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    private readonly deps: {
      plain: KeyValueStore;
      secure: KeyValueStore;
      randomBytes: (n: number) => Uint8Array;
    },
  ) {}

  /** Runs operations on one item in order. */
  private serial<T>(key: string, op: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(key) ?? Promise.resolve();
    const next = prev.then(op, op);
    const tail = next.catch(() => undefined);
    this.queues.set(key, tail);
    void tail.then(() => {
      if (this.queues.get(key) === tail) this.queues.delete(key);
    });
    return next;
  }

  getItem(key: string): Promise<string | null> {
    return this.serial(key, () => this.read(key));
  }

  setItem(key: string, value: string): Promise<void> {
    return this.serial(key, () => this.write(key, value));
  }

  removeItem(key: string): Promise<void> {
    return this.serial(key, () => this.remove(key));
  }

  private async read(key: string): Promise<string | null> {
    const stored = await this.deps.plain.getItem(key);
    if (stored == null) return null;
    if (!stored.startsWith(PREFIX)) {
      // Saved before encryption shipped: keep the sign-in; store it encrypted when we can.
      await this.write(key, stored).catch(() => undefined);
      return stored;
    }
    // A SecureStore error propagates: it says nothing about the session.
    const keyHex = await this.deps.secure.getItem(secureKey(key));
    try {
      if (!keyHex) throw new Error("missing key");
      const hex = stored.slice(PREFIX.length);
      if (hex.length <= IV_HEX) throw new Error("too short");
      const iv = aesjs.utils.hex.toBytes(hex.slice(0, IV_HEX));
      const cipher = aesjs.utils.hex.toBytes(hex.slice(IV_HEX));
      const ctr = new aesjs.ModeOfOperation.ctr(
        aesjs.utils.hex.toBytes(keyHex),
        new aesjs.Counter(iv),
      );
      const text = aesjs.utils.utf8.fromBytes(ctr.decrypt(cipher));
      JSON.parse(text);
      return text;
    } catch {
      await this.remove(key);
      return null;
    }
  }

  private async write(key: string, value: string): Promise<void> {
    let keyHex = await this.deps.secure.getItem(secureKey(key));
    if (!keyHex) {
      keyHex = aesjs.utils.hex.fromBytes(this.deps.randomBytes(32));
      await this.deps.secure.setItem(secureKey(key), keyHex);
    }
    const iv = this.deps.randomBytes(16);
    const ctr = new aesjs.ModeOfOperation.ctr(
      aesjs.utils.hex.toBytes(keyHex),
      new aesjs.Counter(iv),
    );
    const cipher = ctr.encrypt(aesjs.utils.utf8.toBytes(value));
    await this.deps.plain.setItem(
      key,
      PREFIX +
        aesjs.utils.hex.fromBytes(iv) +
        aesjs.utils.hex.fromBytes(cipher),
    );
  }

  private async remove(key: string): Promise<void> {
    await this.deps.plain.removeItem(key);
    await this.deps.secure.removeItem(secureKey(key));
  }
}

/**
 * Keeps the last value of each item in memory, so a read doesn't decrypt again. auth-js reads the session on every
 * request. A value is only kept when nothing was written or removed while it was being read or saved.
 */
export function rememberLast(store: KeyValueStore): KeyValueStore {
  const last = new Map<string, string>();
  let changes = 0;
  return {
    async getItem(key) {
      const known = last.get(key);
      if (known !== undefined) return known;
      const at = changes;
      const value = await store.getItem(key);
      if (value !== null && at === changes) last.set(key, value);
      return value;
    },
    async setItem(key, value) {
      const at = ++changes;
      last.delete(key);
      await store.setItem(key, value);
      if (at === changes) last.set(key, value);
    },
    async removeItem(key) {
      changes++;
      last.delete(key);
      await store.removeItem(key);
    },
  };
}

const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** SecureStore with the options every Norte secret uses (also used by the app-lock store). */
export const secureStore: KeyValueStore = {
  getItem: (k) => SecureStore.getItemAsync(k, secureOptions),
  setItem: (k, v) => SecureStore.setItemAsync(k, v, secureOptions),
  removeItem: (k) => SecureStore.deleteItemAsync(k, secureOptions),
};

export function createEncryptedStorage(): EncryptedStorage {
  return new EncryptedStorage({
    plain: AsyncStorage,
    secure: secureStore,
    randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  });
}
