import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { KycDocumentKind } from "@norte/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Rider evidence (KYC photos, receipts) is taken in the app, never picked from
// the gallery (F1.4/F1.5, receipts since 2026-12-04).
const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  CameraType: { back: "back", front: "front" },
}));

vi.mock("expo-image-picker", () => picker);
vi.mock("expo-file-system/legacy", () => ({}));
vi.mock("expo-image-manipulator", () => ({
  SaveFormat: { JPEG: "jpeg" },
  ImageManipulator: {
    manipulate: () => ({
      resize: vi.fn(),
      renderAsync: async () => ({ saveAsync: async () => ({ uri: "file:///small.jpg" }) }),
    }),
  },
}));
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("./supabase", () => ({ supabase: {}, supabaseAnonKey: "", supabaseConfigured: false, supabaseUrl: "" }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { captureKycPhoto } = await import("./kyc-upload");

describe("captureKycPhoto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uses the front camera for the selfie and the rear camera for documents, never the library", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    picker.launchCameraAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///big.jpg", width: 4000, height: 3000 }],
    });

    expect(await captureKycPhoto(KycDocumentKind.Selfie)).toEqual({ uri: "file:///small.jpg", mimeType: "image/jpeg" });
    expect(picker.launchCameraAsync).toHaveBeenLastCalledWith(expect.objectContaining({ cameraType: "front" }));
    await captureKycPhoto(KycDocumentKind.GovernmentId);
    expect(picker.launchCameraAsync).toHaveBeenLastCalledWith(expect.objectContaining({ cameraType: "back" }));
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  it("returns nothing without camera access", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });
    expect(await captureKycPhoto(KycDocumentKind.VehiclePhoto)).toBeNull();
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });
});

describe("no gallery picker in the app", () => {
  const roots = [join(__dirname, ".."), join(__dirname, "..", "..", "app")];

  function sources(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return name === "node_modules" ? [] : sources(path);
      return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
    });
  }

  it("never opens the photo library (camera only for rider evidence)", () => {
    const files = roots.flatMap(sources);
    expect(files.some((file) => /errand-receipts\.ts$/.test(file))).toBe(true);
    expect(files.some((file) => /jobs\.tsx$/.test(file))).toBe(true);
    const offenders = files
      // The Padeliver customer's payment screenshot (F3.4) is the one allowed gallery pick.
      .filter((file) => !/customer-gallery.ts$/.test(file))
      .filter((file) => /launchImageLibraryAsync|requestMediaLibraryPermissionsAsync/.test(readFileSync(file, "utf8")));
    expect(offenders).toEqual([]);
  });
});
