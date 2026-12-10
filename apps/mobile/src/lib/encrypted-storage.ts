import AsyncStorage from "@react-native-async-storage/async-storage";
import aesjs from "aes-js";
import * as SecureStore from "expo-secure-store";

/**
 * Encrypted storage for the Supabase session (F1.12, ADR-042), after Supabase's documented
 * LargeSecureStore for Expo: the session is too big for SecureStore alone, so each write makes a
 * fresh AES-256 key kept in SecureStore and puts only the ciphertext in AsyncStorage.
 * A session saved before this shipped (plain JSON) is kept and re-saved encrypted, so updating the
 * app signs nobody out. Anything unreadable counts as signed out.
 */
export type KeyValueStore = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

const PREFIX = "enc1:";

/** SecureStore keys may only hold letters, digits, ".", "-" and "_". */
const secureKey = (key: string) =>
  `norte.sk.${key.replace(/[^A-Za-z0-9._-]/g, "_")}`;

export class EncryptedStorage implements KeyValueStore {
  constructor(
    private readonly deps: {
      plain: KeyValueStore;
      secure: KeyValueStore;
      randomBytes: (n: number) => Uint8Array;
    },
  ) {}

  async getItem(key: string): Promise<string | null> {
    const stored = await this.deps.plain.getItem(key);
    if (stored == null) return null;
    if (!stored.startsWith(PREFIX)) {
      // Saved before encryption shipped: keep the sign-in, store it encrypted from now on.
      await this.setItem(key, stored);
      return stored;
    }
    try {
      const keyHex = await this.deps.secure.getItem(secureKey(key));
      if (!keyHex) throw new Error("missing key");
      const cipher = aesjs.utils.hex.toBytes(stored.slice(PREFIX.length));
      if (cipher.length === 0) throw new Error("empty");
      const ctr = new aesjs.ModeOfOperation.ctr(
        aesjs.utils.hex.toBytes(keyHex),
        new aesjs.Counter(1),
      );
      const text = aesjs.utils.utf8.fromBytes(ctr.decrypt(cipher));
      JSON.parse(text);
      return text;
    } catch {
      await this.removeItem(key);
      return null;
    }
  }

  async setItem(key: string, value: string): Promise<void> {
    const keyBytes = this.deps.randomBytes(32);
    const ctr = new aesjs.ModeOfOperation.ctr(keyBytes, new aesjs.Counter(1));
    const cipher = ctr.encrypt(aesjs.utils.utf8.toBytes(value));
    await this.deps.secure.setItem(
      secureKey(key),
      aesjs.utils.hex.fromBytes(keyBytes),
    );
    await this.deps.plain.setItem(
      key,
      PREFIX + aesjs.utils.hex.fromBytes(cipher),
    );
  }

  async removeItem(key: string): Promise<void> {
    await this.deps.plain.removeItem(key);
    await this.deps.secure.removeItem(secureKey(key));
  }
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
