import { describe, expect, it } from "vitest";

import { KYC_PHOTO_MAX_EDGE_PX, kycPhotoResize } from "./kyc";
import { ERRAND_PHOTO_MAX_EDGE_PX, fitLongEdge } from "./photos";

describe("fitLongEdge", () => {
  it("shrinks a 12 MP errand photo along its long edge", () => {
    expect(fitLongEdge(4000, 3000, ERRAND_PHOTO_MAX_EDGE_PX)).toEqual({ width: 1600 });
    expect(fitLongEdge(3000, 4000, ERRAND_PHOTO_MAX_EDGE_PX)).toEqual({ height: 1600 });
  });

  it("shrinks a tall phone screenshot by its height", () => {
    expect(fitLongEdge(1080, 2400, ERRAND_PHOTO_MAX_EDGE_PX)).toEqual({ height: 1600 });
  });

  it("leaves photos that already fit alone", () => {
    expect(fitLongEdge(1600, 1200, ERRAND_PHOTO_MAX_EDGE_PX)).toBeNull();
    expect(fitLongEdge(800, 600, ERRAND_PHOTO_MAX_EDGE_PX)).toBeNull();
  });

  it("ignores unknown sizes", () => {
    expect(fitLongEdge(0, 0, ERRAND_PHOTO_MAX_EDGE_PX)).toBeNull();
    expect(fitLongEdge(Number.NaN, 100, ERRAND_PHOTO_MAX_EDGE_PX)).toBeNull();
  });

  it("is the rule KYC photos use, at their own limit", () => {
    expect(kycPhotoResize(4000, 3000)).toEqual(fitLongEdge(4000, 3000, KYC_PHOTO_MAX_EDGE_PX));
    expect(ERRAND_PHOTO_MAX_EDGE_PX).toBeGreaterThan(KYC_PHOTO_MAX_EDGE_PX);
  });
});
