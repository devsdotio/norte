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
// Every upload is shrunk and re-saved without EXIF/GPS (photo-prep); the camera's file is never sent as-is.
const prep = vi.hoisted(() => ({ preparePhotoForUpload: vi.fn(async () => ({ uri: "file:///small.jpg", mimeType: "image/jpeg" })) }));
vi.mock("./photo-prep", () => prep);
const db = vi.hoisted(() => ({ upload: vi.fn(), rpc: vi.fn() }));
vi.mock("./supabase", () => ({ supabase: { storage: { from: () => ({ upload: db.upload }) }, rpc: db.rpc } }));
vi.mock("@/prototype/backend", () => ({}));
vi.mock("@/prototype/mode", () => ({ PROTOTYPE_MODE: false }));

const { captureErrandReceiptPhoto, submitErrandReceipt } = await import("./errand-receipts");

describe("captureErrandReceiptPhoto", () => {
  beforeEach(() => vi.clearAllMocks());

  it("opens the rear camera and never the photo library", async () => {
    picker.requestCameraPermissionsAsync.mockResolvedValue({ granted: true });
    picker.launchCameraAsync.mockResolvedValue({
      canceled: false,
      assets: [{ uri: "file:///receipt.jpg", mimeType: "image/jpeg", width: 4000, height: 3000 }],
    });

    const result = await captureErrandReceiptPhoto();

    expect(result).toEqual({ photo: { uri: "file:///small.jpg", mimeType: "image/jpeg" } });
    expect(prep.preparePhotoForUpload).toHaveBeenCalledWith("file:///receipt.jpg", 4000, 3000);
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

describe("submitErrandReceipt", () => {
  beforeEach(() => vi.clearAllMocks());

  it("uploads the photo once when the rider submits it again after confirming an over-cap total", async () => {
    db.upload.mockResolvedValue({ error: null });
    db.rpc
      .mockResolvedValueOnce({ data: null, error: { message: "receipt over new customer cap" } })
      .mockResolvedValueOnce({ data: { id: "e1", status: "in_transit" }, error: null });
    const input = { errandId: "e1", fileUri: "file:///small.jpg", mimeType: "image/jpeg", goodsTotalCentavos: 50_000 };

    expect((await submitErrandReceipt(input)).errand).toBeUndefined();
    expect(await submitErrandReceipt({ ...input, confirmOverCap: true })).toEqual({ errand: { id: "e1", status: "in_transit" } });

    expect(db.upload).toHaveBeenCalledTimes(1);
    const paths = db.rpc.mock.calls.map(([, args]) => (args as { p_storage_path: string }).p_storage_path);
    expect(paths[0]).toMatch(/^e1\//);
    expect(paths[1]).toBe(paths[0]);
  });
});
