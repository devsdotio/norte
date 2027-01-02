import { describe, expect, it, vi } from "vitest";

vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("expo-secure-store", () => ({ WHEN_UNLOCKED_THIS_DEVICE_ONLY: 0 }));
vi.mock("expo-image-picker", () => ({}));
vi.mock("./photo-prep", () => ({ preparePhotoForUpload: vi.fn() }));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { CAPTURE_MAX_AGE_MS, createCaptureRecovery } = await import("./capture-recovery");

const capture = { key: "order:pabili", route: "/(customer)/request", draft: { description: "2 kg rice" } };
const taken = { canceled: false as const, assets: [{ uri: "file:///camera.jpg", width: 4000, height: 3000 }] };

/** One phone: `start()` is a fresh start of the app over the same storage. */
function phone(pending: unknown = taken) {
  const map = new Map<string, string>();
  const clock = { now: 1_000 };
  const start = () =>
    createCaptureRecovery({
      store: {
        getItem: async (k) => map.get(k) ?? null,
        setItem: async (k, v) => void map.set(k, v),
        removeItem: async (k) => void map.delete(k),
      },
      pendingResult: async () => pending as never,
      prepare: async () => ({ uri: "file:///small.jpg", mimeType: "image/jpeg" }),
      nowMs: () => clock.now,
    });
  return { map, clock, start };
}

/** Opens the camera and never comes back: Android closed the app. */
async function killedBehindCamera(p: ReturnType<typeof phone>, userId = "u1") {
  const app = p.start();
  await app.recover(userId);
  void app.withCapture(capture, () => new Promise(() => undefined));
  await vi.waitFor(() => expect(p.map.size).toBe(1));
}

describe("capture recovery", () => {
  it("hands the draft and the photo back to the same form, once", async () => {
    const p = phone();
    await killedBehindCamera(p);
    const app = p.start();
    expect(await app.recover("u1")).toBe("/(customer)/request");
    expect(app.take("chat:1")).toBeNull();
    expect(app.take("order:pabili")).toEqual({
      key: "order:pabili",
      draft: { description: "2 kg rice" },
      photo: { uri: "file:///small.jpg", mimeType: "image/jpeg" },
    });
    expect(app.take("order:pabili")).toBeNull();
    expect(await p.start().recover("u1")).toBeNull();
  });

  it("keeps the draft when no photo was taken", async () => {
    const p = phone(null);
    await killedBehindCamera(p);
    const app = p.start();
    await app.recover("u1");
    expect(app.take("order:pabili")).toMatchObject({ draft: { description: "2 kg rice" }, photo: null });
  });

  it("leaves nothing behind after a normal capture, or one that throws", async () => {
    const p = phone();
    const app = p.start();
    await app.recover("u1");
    expect(await app.withCapture(capture, async () => "photo")).toBe("photo");
    await expect(app.withCapture(capture, () => Promise.reject(new Error("no camera")))).rejects.toThrow("no camera");
    expect(p.map.size).toBe(0);
  });

  it("never gives one account's draft to another, and sign-out removes it", async () => {
    const p = phone();
    await killedBehindCamera(p);
    const app = p.start();
    expect(await app.recover("u2")).toBeNull();
    expect(app.take("order:pabili")).toBeNull();
    await app.clear("u1");
    expect(p.map.size).toBe(0);
  });

  it("drops a draft that is over an hour old", async () => {
    const p = phone();
    await killedBehindCamera(p);
    p.clock.now += CAPTURE_MAX_AGE_MS + 1;
    expect(await p.start().recover("u1")).toBeNull();
    expect(p.map.size).toBe(0);
  });
});
