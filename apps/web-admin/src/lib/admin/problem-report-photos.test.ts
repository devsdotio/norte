import { describe, expect, it, vi } from "vitest";

import { signProblemPhotos } from "./problem-report-photos";

describe("signProblemPhotos (F7.4)", () => {
  it("keeps each report's photos in order and leaves out a link that couldn't be made", async () => {
    const sign = vi.fn(async (paths: string[]) => new Map(paths.filter((p) => p !== "c/b.jpg").map((p) => [p, `url:${p}`])));
    const out = await signProblemPhotos(
      [
        { id: "r1", paths: ["c/b.jpg", "c/a.jpg"] },
        { id: "r2", paths: [] },
      ],
      sign,
    );
    expect(out.get("r1")).toEqual(["url:c/a.jpg"]);
    expect(out.get("r2")).toEqual([]);
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it("asks for nothing when no report has photos, and shows none when signing fails", async () => {
    const none = vi.fn();
    expect((await signProblemPhotos([{ id: "r1", paths: [] }], none)).get("r1")).toEqual([]);
    expect(none).not.toHaveBeenCalled();
    const broken = vi.fn(async () => {
      throw new Error("storage down");
    });
    expect((await signProblemPhotos([{ id: "r1", paths: ["c/a.jpg"] }], broken)).get("r1")).toEqual([]);
  });
});
