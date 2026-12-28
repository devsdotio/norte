import { describe, expect, it } from "vitest";

import { mapsLink, parseStorePin, splitPastedPin } from "./store-form";

describe("parseStorePin", () => {
  it("reads a Bogo pin", () => {
    expect(parseStorePin(" 11.0517 ", "124.0057")).toEqual({ pin: { lat: 11.0517, lng: 124.0057 } });
  });

  it("asks for both numbers", () => {
    expect(parseStorePin("", "124")).toEqual({ error: "Enter the latitude and longitude." });
    expect(parseStorePin("11.05", "east")).toEqual({ error: "Enter the latitude and longitude." });
  });

  it("refuses a point off the map", () => {
    expect(parseStorePin("95", "124")).toEqual({ error: "That isn't a place on the map." });
    expect(parseStorePin("11", "190")).toEqual({ error: "That isn't a place on the map." });
  });

  it("catches latitude and longitude typed the wrong way round", () => {
    expect(parseStorePin("124.0057", "11.0517")).toEqual({
      error: "That isn't a place on the map.",
    });
    expect(parseStorePin("60", "11")).toEqual({
      error: "Latitude and longitude look swapped (Bogo is about 11.05, 124.00).",
    });
  });
});

describe("splitPastedPin", () => {
  it("splits a pair copied from a map app", () => {
    expect(splitPastedPin("11.0517, 124.0057")).toEqual({ lat: "11.0517", lng: "124.0057" });
    expect(splitPastedPin("11.0517 124.0057")).toEqual({ lat: "11.0517", lng: "124.0057" });
  });

  it("ignores anything else", () => {
    expect(splitPastedPin("11.0517")).toBeNull();
    expect(splitPastedPin("Bogo plaza")).toBeNull();
  });
});

describe("mapsLink", () => {
  it("opens the pin on Google Maps", () => {
    expect(mapsLink({ lat: 11.0517, lng: 124.0057 })).toBe("https://www.google.com/maps/search/?api=1&query=11.0517,124.0057");
  });
});
