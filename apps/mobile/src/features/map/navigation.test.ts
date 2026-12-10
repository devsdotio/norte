import { describe, expect, it } from "vitest";

import { directionsUrl } from "./navigation";

describe("directionsUrl", () => {
  it("opens directions to the pin, lat first, six decimals", () => {
    expect(directionsUrl({ lng: 124.0057123456, lat: 11.0517 })).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=11.051700,124.005712&travelmode=driving",
    );
  });
});
