import { CUSTOMER_PRIVACY_VERSION } from "@norte/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./mode", () => ({ PROTOTYPE_MODE: true, protoDelay: () => Promise.resolve() }));

/** A storage shared across "reloads": each test imports a fresh backend module, like a page reload. */
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k: string) => data.get(k) ?? null,
    setItem: async (k: string, v: string) => {
      data.set(k, v);
    },
  };
}

async function freshBackend() {
  vi.resetModules();
  return import("./backend");
}

describe("prototype customer data across reloads", () => {
  let storage: ReturnType<typeof memoryStorage>;
  beforeEach(() => {
    storage = memoryStorage();
  });

  it("keeps the name, consent and place after a reload", async () => {
    const first = await freshBackend();
    first.setPrototypeStorage(storage);
    await first.completeCustomerProfile({ displayName: "Maria Santos" });
    await first.saveCustomerAddress({ barangay: "Cogon", landmark: "blue gate", label: "home" });

    const reloaded = await freshBackend();
    reloaded.setPrototypeStorage(storage);
    expect(await reloaded.fetchOwnCustomerProfile()).toEqual({
      displayName: "Maria Santos",
      privacyVersion: CUSTOMER_PRIVACY_VERSION,
      onHold: false,
    });
    expect((await reloaded.fetchDefaultCustomerAddress())?.landmark).toBe("blue gate");
  });

  it("starts empty with no storage, and ignores a broken saved value", async () => {
    const plain = await freshBackend();
    expect((await plain.fetchOwnCustomerProfile()).displayName).toBe("");

    storage.data.set("norte.prototype.customer.v1", "{not json");
    const broken = await freshBackend();
    broken.setPrototypeStorage(storage);
    expect(await broken.fetchDefaultCustomerAddress()).toBeNull();
  });
});
