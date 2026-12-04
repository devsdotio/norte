import { beforeEach, describe, expect, it, vi } from "vitest";

// The receipt total decides what the customer pays at the door, so the photo
// must come from the camera, never the gallery (2026-12-04).
const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(),
  launchCameraAsync: vi.fn(),
  requestMediaLibraryPermissionsAsync: vi.fn(),
  launchImageLibraryAsync: vi.fn(),
  CameraType: { back: "back", front: "front" },
}));

vi.mock("expo-image-picker", () => picker);
vi.mock("react-native", () => ({ Platform: { OS: "android" } }));
vi.mock("./kyc-upload", () => ({
  readFileAsArrayBuffer: vi.fn(),
  resolveKycMime: (_uri: string, mime?: string | null) => mime ?? "image/jpeg",
}));
vi.mock("./supabase", () => ({ supabase: {} }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { captureErrandReceiptPhoto } = await import("./errand-receipts");

describe("captureErrandReceiptPhoto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("opens the rear camera and never the photo library", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    picker.launchCameraAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///receipt.jpg", mimeType: "image/jpeg" }],
    });

    const result = await captureErrandReceiptPhoto();

    expect(result).toEqual({ photo: { uri: "file:///receipt.jpg", mimeType: "image/jpeg" } });
    expect(picker.launchCameraAsync).toHaveBeenCalledWith(
      expect.objectContaining({ cameraType: "back", allowsEditing: false }),
    );
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(picker.requestMediaLibraryPermissionsAsync).not.toHaveBeenCalled();
  });

  it("explains how to allow the camera instead of falling back to the gallery", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: false });

    const result = await captureErrandReceiptPhoto();

    expect(result).toEqual({ error: expect.stringMatching(/allow camera access/i) });
    expect(picker.launchCameraAsync).not.toHaveBeenCalled();
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
  });

  it("reports a closed camera as cancelled, not as an error", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    picker.launchCameraAsync.mockResolvedValue({ canceled: true, assets: [] });

    expect(await captureErrandReceiptPhoto()).toEqual({ cancelled: true });
  });
});
