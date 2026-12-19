import { describe, expect, it, vi } from "vitest";

import { forgetUpload, uploadOnce } from "./upload-once";

function attempt(upload: (path: string) => Promise<{ error?: string }>, fileUri = "file:///a.jpg", errandId = "e1") {
  let n = 0;
  return uploadOnce({ bucket: "b", errandId, fileUri, newPath: () => `${errandId}/p${++n}.jpg`, upload });
}

describe("uploadOnce", () => {
  it("uploads a photo once and reuses its path when the same photo is submitted again", async () => {
    const upload = vi.fn(async () => ({}));
    const first = await attempt(upload, "file:///same.jpg", "e-same");
    const second = await attempt(upload, "file:///same.jpg", "e-same");
    expect(first).toEqual({ path: "e-same/p1.jpg" });
    expect(second).toEqual(first);
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it("does not remember a failed upload", async () => {
    const failing = vi.fn(async () => ({ error: "offline" }));
    expect(await attempt(failing, "file:///f.jpg", "e-fail")).toEqual({ error: "offline" });
    const ok = vi.fn(async () => ({}));
    expect(await attempt(ok, "file:///f.jpg", "e-fail")).toEqual({ path: "e-fail/p1.jpg" });
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("uploads a retaken photo or another errand's photo anew", async () => {
    const upload = vi.fn(async () => ({}));
    await attempt(upload, "file:///one.jpg", "e-x");
    await attempt(upload, "file:///two.jpg", "e-x");
    await attempt(upload, "file:///one.jpg", "e-y");
    expect(upload).toHaveBeenCalledTimes(3);
  });

  it("uploads again once the photo was recorded and forgotten", async () => {
    const upload = vi.fn(async () => ({}));
    await attempt(upload, "file:///r.jpg", "e-r");
    forgetUpload("b", "e-r", "file:///r.jpg");
    await attempt(upload, "file:///r.jpg", "e-r");
    expect(upload).toHaveBeenCalledTimes(2);
  });
});
