import { KycDocumentKind } from "@norte/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ value: { data: { session: { access_token: "t" } as object | null }, error: null as object | null } }));
vi.mock("./supabase", () => ({
  supabase: { auth: { getSession: async () => session.value } },
  supabaseUrl: "https://x.supabase.co",
  supabaseAnonKey: "k",
  supabaseConfigured: true,
}));
vi.mock("expo-file-system/legacy", () => ({
  getInfoAsync: async () => ({ exists: true, size: 2000 }),
  readAsStringAsync: async () => Buffer.alloc(2000, 1).toString("base64"),
}));
vi.mock("expo-image-picker", () => ({}));
vi.mock("./photo-prep", () => ({}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { uploadKycDocument } = await import("./kyc-upload");
const send = () => uploadKycDocument({ kind: KycDocumentKind.Selfie, fileUri: "file:///a.jpg", mimeType: "image/jpeg" });

afterEach(() => {
  vi.unstubAllGlobals();
  session.value = { data: { session: { access_token: "t" } }, error: null };
});

describe("uploadKycDocument: is the same photo worth sending again?", () => {
  it("yes when there was no signal", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Network request failed")));
    expect(await send()).toMatchObject({ notSent: true });
  });

  it("yes when the session couldn't be refreshed without signal", async () => {
    session.value = { data: { session: null }, error: { name: "AuthRetryableFetchError" } };
    expect(await send()).toMatchObject({ notSent: true });
  });

  it("no when the server refused the photo, or the person is signed out", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: "Too blurry" }), { status: 400 })));
    expect(await send()).toEqual({ error: "Too blurry" });
    session.value = { data: { session: null }, error: null };
    expect((await send()).notSent).toBeUndefined();
  });

  it("no error once it went through", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("{}", { status: 200 })));
    expect(await send()).toEqual({});
  });
});
